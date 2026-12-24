package main

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSync(t *testing.T) {
	dir := t.TempDir()
	s, err := open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { s.db.Close() }()
	req := func(method, path, token string, data []byte, status int) []byte {
		r := httptest.NewRequest(method, "/v1/"+path, bytes.NewReader(data))
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: got %d want %d", method, path, w.Code, status)
		}
		return w.Body.Bytes()
	}
	password := random(16)
	add := func(name string) *account {
		u, err := makeAccount(name, []byte(password))
		if err != nil {
			t.Fatal(err)
		}
		if err = s.change("add", name, u); err != nil {
			t.Fatal(err)
		}
		return u
	}
	alice := add("alice")
	add("bob")
	login := func(name, pw string, status int) string {
		payload, _ := json.Marshal(map[string]string{"Username": name, "Password": pw})
		var d struct {
			Token  string
			UserID string
		}
		body := req("POST", "login", "", payload, status)
		if status == 200 {
			if err := json.Unmarshal(body, &d); err != nil || d.Token == "" || !idPattern.MatchString(d.UserID) {
				t.Fatal("invalid login")
			}
		}
		return d.Token
	}
	a, b, c := login("alice", password, 200), login("alice", password, 200), login("bob", password, 200)
	req("POST", "pair", "", nil, 401)
	req("GET", "pull?since=0", "", nil, 401)
	post := func(id string, v int64, data string) []byte {
		raw, err := json.Marshal(batch{id, v, []change{{"bank:abc", json.RawMessage(data)}}})
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	first := post("batch-number-1", 0, "{\"id\":\"abc\"}")
	req("POST", "commit", a, first, 200)
	s.db.Close()
	s, err = open(dir)
	if err != nil {
		t.Fatal(err)
	}
	req("POST", "commit", a, first, 200)
	req("POST", "commit", b, first, 200)
	req("POST", "commit", c, post("batch-number-1", 0, "{\"id\":\"bob\"}"), 200)
	req("POST", "commit", b, post("other-batch-1", 0, "null"), 409)
	var p page
	if err = json.Unmarshal(req("GET", "pull?since=0", b, nil, 200), &p); err != nil || p.Head != 1 || p.Next != 1 || len(p.Changes) != 1 {
		t.Fatal("lost ack", err)
	}
	req("POST", "commit", b, post("batch-number-2", 1, "null"), 200)
	req("POST", "commit", a, first, 200)
	if err = json.Unmarshal(req("GET", "pull?since=1", a, nil, 200), &p); err != nil || p.Head != 2 || string(p.Changes[0].Value) != "null" {
		t.Fatal("tombstone")
	}
	note := []byte(`{"ID":"pending-note-1","Base":2,"Changes":[{"Key":"note:abc:q1","Value":{"bankId":"abc","questionId":"q1","addedAt":1}}]}`)
	req("POST", "commit", a, note, 200)
	req("POST", "commit", b, note, 200)
	if err = json.Unmarshal(req("GET", "pull?since=2", b, nil, 200), &p); err != nil || p.Head != 3 || len(p.Changes) != 1 || p.Changes[0].Key != "note:abc:q1" {
		t.Fatal("note sync or duplicate receipt")
	}
	img := []byte("picture")
	key := "images/" + hash(img)
	req("PUT", key, a, []byte("corrupt"), 400)
	req("HEAD", key, b, nil, 404)
	req("PUT", key, a, img, 204)
	if !bytes.Equal(req("GET", key, b, nil, 200), img) {
		t.Fatal("asset")
	}
	req("HEAD", key, c, nil, 404)
	req("GET", key, c, nil, 404)
	if err = json.Unmarshal(req("GET", "pull?since=0", c, nil, 200), &p); err != nil || p.Head != 1 || len(p.Changes) != 1 || string(p.Changes[0].Value) != "{\"id\":\"bob\"}" {
		t.Fatal("cross-account data")
	}
	req("PUT", key, c, img, 204)
	now := time.Now().UTC()
	if err = s.backup(now, false); err != nil {
		t.Fatal(err)
	}
	z, err := zip.OpenReader(filepath.Join(dir, "backups", now.Format(time.DateOnly)+".zip"))
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if len(z.File) != 3 {
		t.Fatal("incomplete backup")
	}
	if _, err = z.Open("images/" + alice.id + "/" + hash(img)); err != nil {
		t.Fatal(err)
	}
	req("POST", "logout", a, nil, 204)
	req("GET", "pull?since=2", a, nil, 401)
	req("GET", "pull?since=2", b, nil, 200)
	next := random(16)
	updated, _ := makeAccount("alice", []byte(next))
	if err = s.change("passwd", "alice", updated); err != nil {
		t.Fatal(err)
	}
	req("GET", "pull?since=2", b, nil, 401)
	login("alice", password, 401)
	fresh := login("alice", next, 200)
	req("POST", "commit", fresh, first, 200)
	if err = s.change("disable", "alice", nil); err != nil {
		t.Fatal(err)
	}
	req("GET", "pull?since=0", fresh, nil, 401)
	login("alice", next, 401)
	if err = s.change("enable", "alice", nil); err != nil {
		t.Fatal(err)
	}
	req("GET", "pull?since=0", fresh, nil, 401)
	login("alice", next, 200)
	for i := 0; i < 5; i++ {
		login("alice", "bad", 401)
	}
	login("alice", next, 429)
	req("GET", "pull?since=1", c, nil, 200)
}

func TestMigration(t *testing.T) {
	dir := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(dir, "quiz.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE devices(id TEXT,secret TEXT); CREATE TABLE codes(secret TEXT,expires INTEGER);
 CREATE TABLE receipts(device TEXT,op TEXT,version INTEGER); CREATE TABLE docs(k TEXT,v BLOB,version INTEGER);
 INSERT INTO docs VALUES('bank:a','{}',11); INSERT INTO receipts VALUES('device','op',11);
 INSERT INTO devices VALUES('old','old');`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	img := []byte("old")
	if err = os.Mkdir(filepath.Join(dir, "images"), 0700); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "images", hash(img)), img, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = open(dir); err == nil {
		t.Fatal("must explicitly assign V3 data")
	}
	a, _ := makeAccount("owner", []byte(random(16)))
	s, err := setup(dir, a)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	var ok bool
	err = s.db.QueryRow("SELECT EXISTS(SELECT 1 FROM docs d JOIN receipts r USING(uid,version) JOIN users u ON u.id=d.uid WHERE d.uid=? AND u.legacy=1 AND d.version=11) AND NOT EXISTS(SELECT 1 FROM devices)", a.id).Scan(&ok)
	if err != nil || !ok {
		t.Fatal("migration", err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "images", a.id, hash(img)))
	if err != nil || !bytes.Equal(data, img) {
		t.Fatal("image", err)
	}
}

func TestEmptyUpgradeAndLimits(t *testing.T) {
	dir := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(dir, "quiz.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec("CREATE TABLE devices(id TEXT,secret TEXT); CREATE TABLE codes(secret TEXT,expires INTEGER); CREATE TABLE receipts(device TEXT,op TEXT,version INTEGER); CREATE TABLE docs(k TEXT,v BLOB,version INTEGER); INSERT INTO codes VALUES('unused',42)")
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	s, err := open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	var v int
	if err = s.db.QueryRow("PRAGMA user_version").Scan(&v); err != nil || v != 4 {
		t.Fatal(err, v)
	}
	if _, err = makeAccount("test", []byte("短密码")); err == nil {
		t.Fatal("accepted short password")
	}
	r := httptest.NewRequest("POST", "/v1/login", nil)
	r.RemoteAddr = "192.0.2.5:3900"
	r.Header.Set("X-Real-IP", "192.0.2.7")
	t.Setenv("SYNC_PROXY_IP", "192.0.2.1")
	if loginIP(r) != "192.0.2.5" {
		t.Fatal("untrusted proxy")
	}
	t.Setenv("SYNC_PROXY_IP", "192.0.2.5")
	if loginIP(r) != "192.0.2.7" {
		t.Fatal("trusted proxy")
	}
	for i := 0; i < 31; i++ {
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if (i < 30 && w.Code != 400) || (i == 30 && w.Code != 429) {
			t.Fatal(i, w.Code)
		}
	}
}

func TestCORS(t *testing.T) {
	dir := t.TempDir()
	s, err := open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()

	// 默认允许 *，OPTIONS 预检直接返回 204
	t.Setenv("SYNC_CORS_ORIGIN", "")
	r1 := httptest.NewRequest("OPTIONS", "/v1/login", nil)
	r1.Header.Set("Origin", "https://misaka-666.github.io")
	w1 := httptest.NewRecorder()
	s.ServeHTTP(w1, r1)
	if w1.Code != 204 {
		t.Fatalf("OPTIONS status got %d want 204", w1.Code)
	}
	if got := w1.Header().Get("Access-Control-Allow-Origin"); got != "*" {
		t.Fatalf("default ACAO got %q want *", got)
	}
	if got := w1.Header().Get("Access-Control-Allow-Headers"); got != "Authorization, Content-Type" {
		t.Fatalf("ACAH got %q", got)
	}

	// 白名单精确匹配并回显 Origin + Vary: Origin
	t.Setenv("SYNC_CORS_ORIGIN", "https://misaka-666.github.io, https://quiz.example.com")
	r2 := httptest.NewRequest("OPTIONS", "/v1/login", nil)
	r2.Header.Set("Origin", "https://misaka-666.github.io")
	w2 := httptest.NewRecorder()
	s.ServeHTTP(w2, r2)
	if w2.Code != 204 || w2.Header().Get("Access-Control-Allow-Origin") != "https://misaka-666.github.io" || w2.Header().Get("Vary") != "Origin" {
		t.Fatalf("allowlist match failed: code=%d acao=%q vary=%q", w2.Code, w2.Header().Get("Access-Control-Allow-Origin"), w2.Header().Get("Vary"))
	}

	// 非白名单 Origin 不回显 ACAO
	r3 := httptest.NewRequest("GET", "/v1/pull?since=0", nil)
	r3.Header.Set("Origin", "https://evil.example.com")
	w3 := httptest.NewRecorder()
	s.ServeHTTP(w3, r3)
	if w3.Code != 401 || w3.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("disallowed origin got code=%d acao=%q", w3.Code, w3.Header().Get("Access-Control-Allow-Origin"))
	}
}
