package main

import (
	"archive/zip"
	"io"
	"log"
	"os"
	"path/filepath"
	"time"
)

func (s *server) daily() {
	for {
		if err := s.backup(time.Now().UTC(), false); err != nil {
			log.Print("daily backup failed")
		}
		time.Sleep(time.Hour)
	}
}
func (s *server) backup(now time.Time, force bool) error {
	dir := filepath.Join(s.dir, "backups")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	dest := filepath.Join(dir, now.Format(time.DateOnly)+".zip")
	if _, err := os.Stat(dest); err == nil && !force {
		return nil
	}
	if !force {
		var count int
		if err := s.db.QueryRow("SELECT EXISTS(SELECT 1 FROM users)").Scan(&count); err != nil {
			return err
		}
		if count == 0 {
			return nil
		}
	}
	tmp, err := os.CreateTemp(dir, ".backup-")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	db := tmp.Name() + ".sqlite"
	defer os.Remove(db)
	if _, err = s.db.Exec("VACUUM INTO ?", db); err != nil {
		return err
	}
	z := zip.NewWriter(tmp)
	add := func(name, path string) error {
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		w, err := z.Create(name)
		if err != nil {
			return err
		}
		_, err = io.Copy(w, f)
		return err
	}
	if err = add("quiz.sqlite", db); err != nil {
		return err
	}
	images, err := os.ReadDir(filepath.Join(s.dir, "images"))
	if err != nil {
		return err
	}
	for _, user := range images {
		if !user.IsDir() || !idPattern.MatchString(user.Name()) {
			continue
		}
		folder := filepath.Join(s.dir, "images", user.Name())
		items, err := os.ReadDir(folder)
		if err != nil {
			return err
		}
		for _, item := range items {
			if item.Type().IsRegular() && hashPattern.MatchString(item.Name()) {
				if err := add("images/"+user.Name()+"/"+item.Name(), filepath.Join(folder, item.Name())); err != nil {
					return err
				}
			}
		}
	}
	if err = z.Close(); err != nil {
		return err
	}
	if err = tmp.Sync(); err != nil {
		return err
	}
	if err = tmp.Close(); err != nil {
		return err
	}
	if err = os.Rename(tmp.Name(), dest); err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, item := range entries {
		day, err := time.Parse("2006-01-02.zip", item.Name())
		if err == nil && !item.IsDir() && day.Before(now.Truncate(24*time.Hour).AddDate(0, 0, -29)) {
			if err = os.Remove(filepath.Join(dir, item.Name())); err != nil {
				return err
			}
		}
	}
	return nil
}
