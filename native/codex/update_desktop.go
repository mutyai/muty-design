//go:build desktop && (darwin || windows)

package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"fyne.io/systray"
)

const checkUpdateTitle = "Check for Updates…"

func manageUpdates(ctx context.Context, menu *systray.MenuItem, running chan struct{}, quit func()) {
	filename := installerName(runtime.GOOS, runtime.GOARCH)
	// Check quietly after launch and daily while the connector stays running.
	timer := time.NewTimer(20 * time.Second)
	defer timer.Stop()
	var available string
	for {
		var manual bool
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		case <-menu.ClickedCh:
			manual = true
			menu.SetTitle(desktopText("connector.checking_for_updates"))
			menu.Disable()
		}

		client, cleanup, err := newUpdateClient(ctx, os.Environ(), systemProxyRoutes)
		var release connectorRelease
		if err == nil {
			release, err = checkRelease(ctx, client, releaseDirectory, filename)
		}
		if ctx.Err() != nil {
			cleanup()
			return
		}
		switch {
		case err != nil:
			if manual {
				updateDialog(desktopText("connector.couldn_t_check_for_updates"), desktopText("connector.try_again_in_a_moment"), "")
			}
		case !newerRelease(release.Version, connectorVersion):
			available = ""
			if manual {
				updateDialog(desktopText("connector.muty_connector_is_up_to_date"), desktopText("connector.installed_version_s", connectorVersion), "")
			}
		default:
			available = release.Version
			if manual && updateDialog(desktopText("connector.muty_connector_s_is_available", release.Version),
				desktopText("connector.installed_version_s_download_and_install_the_update", connectorVersion), "Download and Install…") {
				menu.SetTitle(desktopText("connector.downloading_update"))
				if err := installUpdate(ctx, client, filename, release, running, menu); err == nil {
					cleanup()
					quit()
					return
				} else if errors.Is(err, errConnectorBusy) {
					updateDialog(desktopText("connector.a_task_is_running"), desktopText("connector.try_updating_when_your_current_task_is_finished"), "")
				} else if ctx.Err() == nil {
					if updateDialog(desktopText("connector.couldn_t_open_the_update"), desktopText("connector.open_the_download_page_to_install_the_update"), "Open Download Page") {
						openBrowser(releaseDirectory + "?connect=local")
					}
				}
			}
		}
		cleanup()
		menu.SetTitle(desktopText(checkUpdateTitle))
		if available != "" {
			menu.SetTitle(desktopText("connector.update_available_s", available))
		}
		menu.Enable()
		timer.Reset(24 * time.Hour)
	}
}

var errConnectorBusy = errors.New("connector is running a task")

func installUpdate(ctx context.Context, client *http.Client, filename string, release connectorRelease, running chan struct{}, menu *systray.MenuItem) error {
	cache, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	folder := filepath.Join(cache, "Muty Connector", "Updates")
	if err := os.MkdirAll(folder, 0700); err != nil {
		return err
	}
	installer, err := downloadInstaller(ctx, client, releaseDirectory, filename, folder, release, func(percent int) {
		menu.SetTitle(desktopText("connector.downloading_update") + " " + fmt.Sprintf("%d%%", percent))
	})
	if err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	select {
	case running <- struct{}{}:
	default:
		return errConnectorBusy
	}
	menu.SetTitle(desktopText("connector.opening_installer"))
	if err := launchInstaller(installer); err != nil {
		<-running
		return err
	}
	return nil
}
