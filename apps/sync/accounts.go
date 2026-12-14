package main

import (
	"bytes"
	"crypto/subtle"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
	"golang.org/x/term"
)

const schemaSQL = `
CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,salt TEXT NOT NULL,digest BLOB NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,legacy INTEGER NOT NULL DEFAULT 0);
CREATE TABLE devices(id TEXT PRIMARY KEY,uid TEXT NOT NULL,secret TEXT UNIQUE);
CREATE INDEX user_devices ON devices(uid);
CREATE TABLE receipts(uid TEXT NOT NULL,op TEXT NOT NULL,version INTEGER,PRIMARY KEY(uid,op));
CREATE TABLE docs(uid TEXT NOT NULL,k TEXT NOT NULL,v BLOB,version INTEGER NOT NULL,PRIMARY KEY(uid,k),UNIQUE(uid,version));
PRAGMA user_version=4;`

var idPattern = regexp.MustCompile("^[a-f0-9]{32}$")
var namePattern = regexp.MustCompile(`^[\p{L}\p{N}_.-]{1,64}$`)

type account struct {
	id, name, salt string
	digest         []byte
}

func derive(password []byte, salt string) []byte {
	return argon2.IDKey(password, []byte(salt), 2, 19*1024, 1, 32)
}
func makeAccount(name string, password []byte) (*account, error) {
	if !namePattern.MatchString(name) {
		return nil, errors.New("invalid account name")
	}
	if len(password) > 1024 || !utf8.Valid(password) || utf8.RuneCount(password) < 15 {
		return nil, errors.New("password needs at least 15 characters and at most 1024 bytes")
	}
	a := &account{random(16), name, random(16), nil}
	a.digest = derive(password, a.salt)
	return a, nil
}

func promptAccount(name string) *account {
	read := func(label string) []byte {
		fmt.Fprint(os.Stderr, label)
		b, err := term.ReadPassword(int(os.Stdin.Fd()))
		fmt.Fprintln(os.Stderr)
		if err != nil {
			log.Fatal("use an interactive terminal")
		}
		return b
	}
	p := read("Password: ")
	defer clear(p)
	confirm := read("Repeat password: ")
	defer clear(confirm)
	if !bytes.Equal(p, confirm) {
		log.Fatal("passwords differ")
	}
	a, err := makeAccount(name, p)
	if err != nil {
		log.Fatal(err)
	}
	return a
}

func insertUser(tx *sql.Tx, a *account, legacy bool) error {
	_, err := tx.Exec("INSERT INTO users(id,name,salt,digest,legacy) VALUES(?,?,?,?,?)", a.id, a.name, a.salt, a.digest, legacy)
	return err
}

// V3 used user_version=0. Stage image links before committing SQLite so an
// interrupted upgrade leaves the original files usable by the old program.
func (s *server) schema(owner *account) error {
	var version int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version == 4 && owner == nil {
		return nil
	}
	if version != 0 {
		return fmt.Errorf("database version %d cannot be migrated", version)
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var old bool
	if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='docs')").Scan(&old); err != nil {
		return err
	}
	if !old && owner != nil {
		return errors.New("no V3 database found")
	}
	if old {
		var hasRows bool
		if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM docs) OR EXISTS(SELECT 1 FROM devices) OR EXISTS(SELECT 1 FROM receipts)").Scan(&hasRows); err != nil {
			return err
		}
		images := filepath.Join(s.dir, "images")
		entries, err := os.ReadDir(images)
		if err != nil {
			return err
		}
		for _, e := range entries {
			if hashPattern.MatchString(e.Name()) {
				hasRows = true
			}
		}
		if hasRows && owner == nil {
			return errors.New("V3 data found: back up, stop V3, then run /sync migrate OWNER")
		}
		if owner != nil {
			folder := filepath.Join(images, owner.id)
			if err = os.Mkdir(folder, 0700); err != nil {
				return err
			}
			for _, e := range entries {
				if !hashPattern.MatchString(e.Name()) {
					continue
				}
				if !e.Type().IsRegular() {
					return errors.New("invalid V3 image")
				}
				if err = os.Link(filepath.Join(images, e.Name()), filepath.Join(folder, e.Name())); err != nil {
					return err
				}
			}
		}
		if _, err = tx.Exec("ALTER TABLE docs RENAME TO old_docs; ALTER TABLE receipts RENAME TO old_receipts; DROP TABLE devices; DROP TABLE codes;"); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(schemaSQL); err != nil {
		return err
	}
	if owner != nil {
		if err = insertUser(tx, owner, true); err != nil {
			return err
		}
		if _, err = tx.Exec("INSERT INTO docs SELECT ?,k,v,version FROM old_docs", owner.id); err != nil {
			return err
		}
		if _, err = tx.Exec("INSERT INTO receipts SELECT DISTINCT ?,op,version FROM old_receipts", owner.id); err != nil {
			return err
		}
	}
	if old {
		if _, err = tx.Exec("DROP TABLE old_docs; DROP TABLE old_receipts;"); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *server) change(action, name string, a *account) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if action == "add" {
		if err = insertUser(tx, a, false); err != nil {
			return err
		}
	} else {
		var uid string
		if err = tx.QueryRow("SELECT id FROM users WHERE name=?", name).Scan(&uid); err != nil {
			return err
		}
		switch action {
		case "passwd":
			_, err = tx.Exec("UPDATE users SET salt=?,digest=? WHERE id=?", a.salt, a.digest, uid)
		case "enable", "disable":
			_, err = tx.Exec("UPDATE users SET enabled=? WHERE id=?", action == "enable", uid)
		default:
			return errors.New("unknown user action")
		}
		if err != nil {
			return err
		}
		if action != "enable" {
			if _, err = tx.Exec("DELETE FROM devices WHERE uid=?", uid); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}
func (s *server) command(args []string) error {
	var rows *sql.Rows
	var err error
	switch {
	case len(args) == 3 && args[0] == "user":
		var a *account
		if args[1] == "add" || args[1] == "passwd" {
			a = promptAccount(args[2])
		}
		return s.change(args[1], args[2], a)
	case len(args) == 2 && args[0] == "user" && args[1] == "list":
		rows, err = s.db.Query("SELECT name,CASE enabled WHEN 1 THEN 'enabled' ELSE 'disabled' END FROM users ORDER BY name")
	case len(args) == 2 && args[0] == "devices":
		rows, err = s.db.Query("SELECT u.name,d.id FROM devices d JOIN users u ON d.uid=u.id WHERE u.name=?", args[1])
	case len(args) == 2 && args[0] == "revoke":
		res, err := s.db.Exec("DELETE FROM devices WHERE id=?", args[1])
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return errors.New("unknown device")
		}
		return nil
	case len(args) == 1 && args[0] == "backup":
		return s.backup(time.Now().UTC(), true)
	default:
		return errors.New("expected user add|passwd|disable|enable NAME, user list, devices NAME, revoke DEVICE_ID, backup or migrate OWNER")
	}
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var k, v string
		if err = rows.Scan(&k, &v); err != nil {
			return err
		}
		fmt.Println(k, v)
	}
	return rows.Err()
}

type attempt struct {
	count int
	until time.Time
}

func (s *server) limited(key string, limit int, increment bool) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	a := s.attempts[key]
	if !now.Before(a.until) {
		a = attempt{0, now.Add(time.Minute)}
	}
	if a.count >= limit {
		return true
	}
	if increment {
		if len(s.attempts) >= 4096 {
			for k, v := range s.attempts {
				if !now.Before(v.until) {
					delete(s.attempts, k)
				}
			}
			if len(s.attempts) >= 4096 {
				return true
			}
		}
		a.count++
		if a.count == limit {
			a.until = now.Add(time.Minute)
		}
		s.attempts[key] = a
	}
	return false
}

func loginIP(r *http.Request) string {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	// Only the explicitly configured reverse proxy may supply the client address.
	if proxy := os.Getenv("SYNC_PROXY_IP"); proxy != "" && host == proxy {
		if ip := net.ParseIP(strings.TrimSpace(r.Header.Get("X-Real-IP"))); ip != nil {
			return ip.String()
		}
	}
	return host
}

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	busy := func() { w.Header().Set("Retry-After", "60"); w.WriteHeader(429) }
	if s.limited("ip:"+loginIP(r), 30, true) {
		busy()
		return
	}
	var p struct{ Username, Password string }
	if !decode(w, r, &p, 8192) {
		return
	}
	name := strings.TrimSpace(p.Username)
	if !namePattern.MatchString(name) || len(p.Password) > 1024 {
		w.WriteHeader(401)
		return
	}
	key := "user:" + name
	if s.limited(key, 5, false) {
		busy()
		return
	}
	select {
	case s.loginSlots <- struct{}{}:
		defer func() { <-s.loginSlots }()
	default:
		busy()
		return
	}
	var uid, salt string
	var digest []byte
	var legacy bool
	err := s.db.QueryRow("SELECT id,salt,digest,legacy FROM users WHERE name=? AND enabled=1", name).Scan(&uid, &salt, &digest, &legacy)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		check(err)
	}
	if err != nil {
		salt = random(16)
		digest = make([]byte, 32)
	}
	if subtle.ConstantTimeCompare(derive([]byte(p.Password), salt), digest) != 1 || err != nil {
		s.limited(key, 5, true)
		w.WriteHeader(401)
		return
	}
	id, token := random(8), random(32)
	// A reset or disable during Argon2 must not issue a new session.
	res, err := s.db.Exec("INSERT INTO devices SELECT ?,id,? FROM users WHERE id=? AND salt=? AND enabled=1", id, hash([]byte(token)), uid, salt)
	check(err)
	n, err := res.RowsAffected()
	check(err)
	if n != 1 {
		w.WriteHeader(401)
		return
	}
	s.mu.Lock()
	delete(s.attempts, key)
	s.mu.Unlock()
	reply(w, map[string]any{"UserID": uid, "Username": name, "Device": id, "Token": token, "LegacyOwner": legacy})
}
