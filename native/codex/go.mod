module muty-design/local-connector

go 1.26.12

toolchain go1.27.5

require (
	fyne.io/systray v1.12.0
	golang.org/x/net v0.64.0
	golang.org/x/sys v0.50.0
	muty-design/connector-copy v0.0.0
)

require (
	github.com/godbus/dbus/v5 v5.1.0 // indirect
	golang.org/x/text v0.44.0 // indirect
)

replace muty-design/connector-copy => ../../web/locales/connector
