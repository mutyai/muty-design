package main

import (
	"fmt"
	"strings"

	"muty-design/connector-copy"
)

// Use the primary language so regional variants share the same interface.
func connectorLanguage(locale string) string {
	language, _, _ := strings.Cut(strings.ToLower(strings.ReplaceAll(locale, "_", "-")), "-")
	switch language {
	case "zh", "fr", "de", "ja", "es", "en":
		return language
	default:
		return "en"
	}
}

func connectorText(locale, message string) string {
	index, ok := map[string]int{"zh": 1, "fr": 2, "de": 3, "ja": 4, "es": 5}[locale]
	if variants, translated := connectorTranslations[message]; translated {
		return variants[index]
	}
	if ok {
		for _, variants := range connectorTranslations {
			if variants[0] == message {
				return variants[index]
			}
		}
	}
	return message
}

func desktopText(message string, args ...any) string {
	text := connectorText(connectorLanguage(systemLocale()), message)
	if len(args) > 0 {
		return fmt.Sprintf(text, args...)
	}
	return text
}

// Translations follow the order English, Chinese, French, German, Japanese, Spanish.
var connectorTranslations = connectorcopy.Desktop
