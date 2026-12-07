package main

import (
	"golang.org/x/sys/windows/registry"
	"strings"
)

func userTerminalPath() string {
	var paths []string
	for _, location := range []struct {
		root registry.Key
		key  string
	}{
		{registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Control\Session Manager\Environment`},
		{registry.CURRENT_USER, `Environment`},
	} {
		k, err := registry.OpenKey(location.root, location.key, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		value, kind, err := k.GetStringValue("Path")
		k.Close()
		if err != nil {
			continue
		}
		if kind == registry.EXPAND_SZ {
			value, err = registry.ExpandString(value)
			if err != nil {
				continue
			}
		}
		paths = append(paths, value)
	}
	return strings.Join(paths, ";")
}
