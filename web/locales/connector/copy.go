// Package connectorcopy embeds the Connector UI translations in its binary.
package connectorcopy

import (
	_ "embed"
	"encoding/json"
)

//go:embed desktop.json
var desktopJSON []byte

//go:embed authorization.json
var authorizationJSON []byte

// Desktop entries use English, Chinese, French, German, Japanese, then Spanish.
var Desktop = decode[map[string][6]string](desktopJSON)

// Authorization entries follow the order of fields in the consent screen.
var Authorization = decode[map[string][]string](authorizationJSON)

func decode[T any](source []byte) T {
	var translations T
	if err := json.Unmarshal(source, &translations); err != nil {
		panic(err)
	}
	return translations
}
