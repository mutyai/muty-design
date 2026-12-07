package main

import (
	"errors"
	"net"
	"net/url"
	"path"
	"strings"
)

// WinHTTP returns protocol mappings in the same format as Internet Options.
// A bare address applies to both HTTP schemes; SOCKS is the final fallback.
func windowsProxyRoutes(addresses, bypass string, u *url.URL) ([]string, error) {
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	split := func(c rune) bool { return c == ';' || c == ' ' || c == '\t' || c == '\n' }
	for _, token := range strings.FieldsFunc(strings.ToLower(bypass), split) {
		if token == "<local>" && !strings.Contains(host, ".") && net.ParseIP(host) == nil {
			return []string{""}, nil
		}
		if _, block, err := net.ParseCIDR(token); err == nil && block.Contains(net.ParseIP(host)) {
			return []string{""}, nil
		}
		if token == host || token == strings.ToLower(u.Host) {
			return []string{""}, nil
		}
		if ok, _ := path.Match(token, host); ok {
			return []string{""}, nil
		}
		if ok, _ := path.Match(token, strings.ToLower(u.Host)); ok {
			return []string{""}, nil
		}
	}
	var matched, defaults, socks []string
	for _, part := range strings.FieldsFunc(addresses, split) {
		protocol, address, named := strings.Cut(part, "=")
		if !named {
			address = protocol
			protocol = ""
		}
		protocol = strings.ToLower(protocol)
		if protocol != "" && protocol != u.Scheme && protocol != "socks" {
			continue
		}
		if !strings.Contains(address, "://") {
			scheme := "http"
			if protocol == "socks" {
				scheme = "socks5"
			}
			address = scheme + "://" + address
		}
		p, err := url.Parse(address)
		if err != nil || p.Hostname() == "" {
			return nil, errors.New("invalid system proxy")
		}
		switch protocol {
		case u.Scheme:
			matched = append(matched, p.String())
		case "socks":
			socks = append(socks, p.String())
		default:
			defaults = append(defaults, p.String())
		}
	}
	if len(matched) > 0 {
		return matched, nil
	}
	if len(defaults) > 0 {
		return defaults, nil
	}
	if len(socks) > 0 {
		return socks, nil
	}
	return []string{""}, nil
}
