package main

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

type server struct {
	db         *sql.DB
	dir        string
	loginSlots chan struct{}
	mu         sync.Mutex
	attempts   map[string]attempt
}
type change struct {
	Key   string
	Value json.RawMessage
}
type batch struct {
	ID      string
	Base    int64
	Changes []change
}
type page struct {
	Head    int64
	Next    int64
	Changes []change
}

var hashPattern = regexp.MustCompile("^[a-f0-9]{64}$")
var keyPattern = regexp.MustCompile("^(bank|wrong|fav|slash|note|record|progress|session|sheet|answer|done):.+$")

const maxJSON = 32 << 20

func hash(b []byte) string { sum := sha256.Sum256(b); return hex.EncodeToString(sum[:]) }
func random(n int) string  { b := make([]byte, n); rand.Read(b); return hex.EncodeToString(b) }

func open(dir string) (*server, error) { return setup(dir, nil) }
func setup(dir string, owner *account) (*server, error) {
	if err := os.MkdirAll(filepath.Join(dir, "images"), 0700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", filepath.Join(dir, "quiz.sqlite")+"?_pragma=busy_timeout(5000)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &server{db: db, dir: dir, loginSlots: make(chan struct{}, 2), attempts: make(map[string]attempt)}
	if _, err = db.Exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;"); err == nil {
		err = s.schema(owner)
	}
	if err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}
func reply(w http.ResponseWriter, data any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(data)
}
func check(err error) {
	if err != nil {
		panic(err)
	}
}
func decode(w http.ResponseWriter, r *http.Request, target any, limit int64) bool {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		w.WriteHeader(413)
		return false
	}
	if json.Unmarshal(b, target) != nil {
		w.WriteHeader(400)
		return false
	}
	return true
}
func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if recover() != nil {
			log.Print("request failed")
			w.WriteHeader(500)
		}
	}()
	w.Header().Set("Cache-Control", "no-store")
	if origin := r.Header.Get("Origin"); origin != "" {
		allowed := os.Getenv("SYNC_CORS_ORIGIN")
		if allowed == "" || allowed == "*" {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		} else {
			for _, item := range strings.Split(allowed, ",") {
				if strings.TrimSpace(item) == origin {
					w.Header().Set("Access-Control-Allow-Origin", origin)
					w.Header().Set("Vary", "Origin")
					break
				}
			}
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		w.Header().Set("Access-Control-Max-Age", "86400")
	}
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method == "POST" && r.URL.Path == "/v1/login" {
		s.login(w, r)
		return
	}
	token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	var device, uid string
	if token == r.Header.Get("Authorization") || !hashPattern.MatchString(token) {
		w.WriteHeader(401)
		return
	}
	err := s.db.QueryRow("SELECT d.id,d.uid FROM devices d JOIN users u ON d.uid=u.id WHERE d.secret=? AND u.enabled=1", hash([]byte(token))).Scan(&device, &uid)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		check(err)
	}
	if err != nil {
		w.WriteHeader(401)
		return
	}
	switch {
	case r.Method == "POST" && r.URL.Path == "/v1/logout":
		_, err := s.db.Exec("DELETE FROM devices WHERE id=?", device)
		check(err)
		w.WriteHeader(204)
	case r.Method == "POST" && r.URL.Path == "/v1/commit":
		s.commit(w, r, uid)
	case r.Method == "GET" && r.URL.Path == "/v1/pull":
		s.pull(w, r, uid)
	case strings.HasPrefix(r.URL.Path, "/v1/images/"):
		s.image(w, r, uid)
	default:
		w.WriteHeader(404)
	}
}
func head(tx *sql.Tx, uid string) int64 {
	var v int64
	check(tx.QueryRow("SELECT coalesce(max(version),0) FROM docs WHERE uid=?", uid).Scan(&v))
	return v
}

// Check receipts before Base. A reply lost after commit must never cause another write.
func (s *server) commit(w http.ResponseWriter, r *http.Request, uid string) {
	var b batch
	if !decode(w, r, &b, maxJSON) {
		return
	}
	if len(b.ID) < 12 || len(b.ID) > 160 || len(b.Changes) == 0 {
		w.WriteHeader(400)
		return
	}
	tx, err := s.db.Begin()
	check(err)
	defer tx.Rollback()
	var v int64
	err = tx.QueryRow("SELECT version FROM receipts WHERE uid=? AND op=?", uid, b.ID).Scan(&v)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		check(err)
	}
	if errors.Is(err, sql.ErrNoRows) {
		v = head(tx, uid)
		if b.Base != v {
			w.WriteHeader(409)
			return
		}
		stmt, err := tx.Prepare("INSERT INTO docs VALUES(?,?,?,?) ON CONFLICT(uid,k) DO UPDATE SET v=excluded.v, version=excluded.version")
		check(err)
		defer stmt.Close()
		for _, c := range b.Changes {
			if !keyPattern.MatchString(c.Key) || len(c.Key) > 8192 || len(c.Value) == 0 || (c.Value[0] != '{' && string(c.Value) != "null") {
				w.WriteHeader(400)
				return
			}
			v++
			_, err = stmt.Exec(uid, c.Key, []byte(c.Value), v)
			check(err)
		}
		_, err = tx.Exec("INSERT INTO receipts VALUES(?,?,?)", uid, b.ID, v)
		check(err)
		check(tx.Commit())
	}
	reply(w, map[string]any{"Version": v, "ID": b.ID})
}
func (s *server) pull(w http.ResponseWriter, r *http.Request, uid string) {
	since, err := strconv.ParseInt(r.URL.Query().Get("since"), 10, 64)
	if err != nil || since < 0 {
		w.WriteHeader(400)
		return
	}
	tx, err := s.db.Begin()
	check(err)
	defer tx.Rollback()
	p := page{head(tx, uid), since, []change{}}
	if since > p.Head {
		w.WriteHeader(409)
		return
	}
	rows, err := tx.Query("SELECT k,v,version FROM docs WHERE uid=? AND version>? ORDER BY version", uid, since)
	check(err)
	defer rows.Close()
	size := 0
	for rows.Next() {
		var c change
		var data []byte
		check(rows.Scan(&c.Key, &data, &p.Next))
		c.Value = data
		p.Changes = append(p.Changes, c)
		size += len(data) + len(c.Key) + 32
		if size > 4<<20 {
			break
		}
	}
	check(rows.Err())
	rows.Close()
	check(tx.Commit())
	reply(w, p)
}
func (s *server) image(w http.ResponseWriter, r *http.Request, uid string) {
	key := strings.TrimPrefix(r.URL.Path, "/v1/images/")
	if !hashPattern.MatchString(key) {
		w.WriteHeader(400)
		return
	}
	path := filepath.Join(s.dir, "images", uid, key)
	switch r.Method {
	case "GET", "HEAD":
		w.Header().Set("Content-Type", "application/octet-stream")
		http.ServeFile(w, r, path)
	case "PUT":
		check(os.MkdirAll(filepath.Dir(path), 0700))
		f, err := os.CreateTemp(filepath.Dir(path), ".upload-")
		check(err)
		defer os.Remove(f.Name())
		defer f.Close()
		h := sha256.New()
		n, err := io.Copy(io.MultiWriter(f, h), http.MaxBytesReader(w, r.Body, 20<<20))
		if err != nil || n == 0 || hex.EncodeToString(h.Sum(nil)) != key {
			w.WriteHeader(400)
			return
		}
		check(f.Sync())
		check(f.Close())
		check(os.Rename(f.Name(), path))
		w.WriteHeader(204)
	default:
		w.WriteHeader(405)
	}
}
func main() {
	dir := os.Getenv("SYNC_DATA")
	if dir == "" {
		dir = "data"
	}
	args := os.Args[1:]
	var owner *account
	if len(args) == 2 && args[0] == "migrate" {
		owner = promptAccount(args[1])
	}
	s, err := setup(dir, owner)
	if err != nil {
		log.Fatal(err)
	}
	defer s.db.Close()
	if owner != nil {
		log.Print("migration complete")
		return
	}
	if len(args) > 0 {
		if err := s.command(args); err != nil {
			log.Fatal(err)
		}
		return
	}
	go s.daily()
	addr := os.Getenv("SYNC_LISTEN")
	if addr == "" {
		addr = "127.0.0.1:8787"
	}
	srv := http.Server{Addr: addr, Handler: s, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 90 * time.Second, WriteTimeout: 120 * time.Second, IdleTimeout: 60 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
