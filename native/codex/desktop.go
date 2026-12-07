//go:build desktop

package main

import (
	"context"
	_ "embed"
	"os"
	"runtime"
	"time"

	"fyne.io/systray"
)

//go:embed icons/menu.png
var macIcon []byte

//go:embed icons/menu.ico
var winIcon []byte

func startDesktop() bool {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	running := make(chan struct{}, 1)
	systray.Run(func() {
		if runtime.GOOS == "darwin" {
			systray.SetIcon(macIcon)
		} else {
			systray.SetIcon(winIcon)
		}
		systray.SetTooltip("Muty Design")
		status := systray.AddMenuItem(desktopText("connector.starting"), "")
		status.Disable()
		open := systray.AddMenuItem(desktopText("connector.open_s", "Muty Design"), "")
		settings := systray.AddMenuItem(desktopText("connector.settings"), "")
		startup := systray.AddMenuItem(desktopText("connector.login_startup_settings"), "")
		settings.Disable()
		open.Disable()
		ready := make(chan *pairings, 1)
		update := systray.AddMenuItem(desktopText(checkUpdateTitle), "Muty Connector "+connectorVersion)
		go manageUpdates(ctx, update, running, func() {
			cancel()
			systray.Quit()
		})
		quit := systray.AddMenuItem(desktopText("connector.quit_muty_connector"), "")
		go func() {
			defer close(done)
			err := run(ctx, func(p *pairings) { status.SetTitle(desktopText("connector.ready")); ready <- p }, false, running)
			if err != nil && ctx.Err() == nil {
				status.SetTitle(desktopText("connector.unavailable"))
			}
		}()
		if len(os.Args) > 1 && os.Args[1] == "--fresh-install" {
			setupLoginItem()
		}
		go func() {
			var pairs *pairings
			for {
				select {
				case pairs = <-ready:
					settings.Enable()
					open.Enable()
					open.SetTitle(pairs.openTitle())
				case <-open.ClickedCh:
					if pairs != nil {
						go openBrowser(pairs.homepage())
					}
				case <-settings.ClickedCh:
					if pairs != nil {
						go pairs.openSettings(func() { open.SetTitle(pairs.openTitle()) })
					}
				case <-startup.ClickedCh:
					go openLoginStartupSettings()
				case <-quit.ClickedCh:
					cancel()
					systray.Quit()
					return
				case <-ctx.Done():
					return
				}
			}
		}()
	}, func() { cancel() })
	select {
	case <-done:
	case <-time.After(4 * time.Second):
	}
	return true
}
