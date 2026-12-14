package main

import (
	"net/http/httptest"
	"os"
	"os/exec"
	"testing"
)

func TestHarmonyQueues(t *testing.T) {
	if _, err := os.Stat("../../test/harmony-parser-regression/cloud-sync.mjs"); err != nil {
		t.Skip("no source checkout")
	}
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("need Node 24")
	}
	s, err := open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	srv := httptest.NewServer(s)
	defer srv.Close()
	pass := random(16)
	a, err := makeAccount("test", []byte(pass))
	if err != nil {
		t.Fatal(err)
	}
	if err = s.change("add", a.name, a); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("node", "--import", "./test/harmony-parser-regression/ts-node.mjs", "test/harmony-parser-regression/cloud-sync.mjs")
	cmd.Dir = "../.."
	cmd.Env = append(os.Environ(), "MISAKA_TEST_URL="+srv.URL, "MISAKA_TEST_A="+pass, "MISAKA_TEST_B="+pass)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("client: %v %.800s", err, out)
	}
	t.Log(string(out))
}
