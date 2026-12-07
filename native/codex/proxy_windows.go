package main

import (
	"errors"
	"net/url"
	"unsafe"

	"golang.org/x/sys/windows"
)

var freeProxyString = windows.NewLazySystemDLL("kernel32.dll").NewProc("GlobalFree")
var winHTTP = windows.NewLazySystemDLL("winhttp.dll")
var currentProxy = winHTTP.NewProc("WinHttpGetIEProxyConfigForCurrentUser")
var openWinHTTP = winHTTP.NewProc("WinHttpOpen")
var closeWinHTTP = winHTTP.NewProc("WinHttpCloseHandle")
var resolveWinHTTP = winHTTP.NewProc("WinHttpGetProxyForUrl")
var setWinTimeouts = winHTTP.NewProc("WinHttpSetTimeouts")

type currentProxyConfig struct {
	AutoDetect         int32
	PAC, Proxy, Bypass *uint16
}
type autoProxyOptions struct {
	Flags, DetectFlags uint32
	PAC                *uint16
	Reserved           uintptr
	ReservedFlags      uint32
	AutoLogin          int32
}
type resolvedProxy struct {
	Access        uint32
	Proxy, Bypass *uint16
}

func takeWinString(p *uint16) string {
	if p == nil {
		return ""
	}
	defer freeProxyString.Call(uintptr(unsafe.Pointer(p)))
	return windows.UTF16PtrToString(p)
}

func systemProxyRoutes() proxyRoutes {
	var c currentProxyConfig
	ok, _, _ := currentProxy.Call(uintptr(unsafe.Pointer(&c)))
	if ok == 0 {
		return nil
	}
	pac, static, bypass := takeWinString(c.PAC), takeWinString(c.Proxy), takeWinString(c.Bypass)
	if pac == "" && c.AutoDetect == 0 && static == "" {
		return nil
	}
	return func(u *url.URL) ([]string, error) {
		if pac == "" && c.AutoDetect == 0 {
			return windowsProxyRoutes(static, bypass, u)
		}
		userAgent, _ := windows.UTF16PtrFromString("Muty Connector")
		h, _, err := openWinHTTP.Call(uintptr(unsafe.Pointer(userAgent)), 1, 0, 0, 0)
		if h == 0 {
			return nil, err
		}
		defer closeWinHTTP.Call(h)
		setWinTimeouts.Call(h, 5000, 5000, 8000, 8000)
		target, err := windows.UTF16PtrFromString(u.String())
		if err != nil {
			return nil, err
		}
		options := autoProxyOptions{}
		if pac != "" {
			options.Flags = 2
			options.PAC, err = windows.UTF16PtrFromString(pac)
			if err != nil {
				return nil, err
			}
		} else {
			options.Flags = 1
			options.DetectFlags = 3
		}
		var result resolvedProxy
		ok, _, err := resolveWinHTTP.Call(h, uintptr(unsafe.Pointer(target)), uintptr(unsafe.Pointer(&options)), uintptr(unsafe.Pointer(&result)))
		if ok == 0 {
			// No WPAD server is a normal configuration. Follow the user's manual settings.
			if pac == "" && errors.Is(err, windows.Errno(12180)) {
				return windowsProxyRoutes(static, bypass, u)
			}
			return nil, err
		}
		proxies, exceptions := takeWinString(result.Proxy), takeWinString(result.Bypass)
		if result.Access == 1 {
			return []string{""}, nil
		}
		if proxies == "" {
			return nil, errors.New("system returned no proxy")
		}
		return windowsProxyRoutes(proxies, exceptions, u)
	}
}
