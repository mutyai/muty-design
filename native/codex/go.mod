module muty-design/local-connector

go 1.24.0

require (
	muty-design/connector-copy v0.0.0
	fyne.io/systray v1.12.0
	golang.org/x/net v0.49.0
	golang.org/x/sys v0.40.0
)

require (
	github.com/godbus/dbus/v5 v5.1.0 // indirect
	golang.org/x/text v0.33.0 // indirect
)

replace muty-design/connector-copy => ../../web/locales/connector
