package main

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"html/template"
	"maps"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode"
)

type localSettings struct {
	Sites map[string]string
	Home  string
}

func (p *pairings) settingsPath() string {
	return filepath.Join(filepath.Dir(p.file), "settings.json")
}

func (p *pairings) loadSettings() error {
	data, err := os.ReadFile(p.settingsPath())
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(data, &p.settings)
}

func (p *pairings) isLocalSite(origin string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.settings.Sites[origin] != ""
}

func (p *pairings) homepage() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.settings.Sites[p.settings.Home] != "" {
		return p.settings.Home
	}
	return appOrigin + "/design"
}

func (p *pairings) openTitle() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	if name := p.settings.Sites[p.settings.Home]; name != "" {
		return desktopText("connector.open_s", name)
	}
	return desktopText("connector.open_s", "Muty Design")
}

func (p *pairings) openSettings(onChange func()) {
	key, err := randomSecret()
	if err != nil {
		return
	}
	p.mu.Lock()
	p.settingsKey = key
	p.settingsUntil = time.Now().Add(15 * time.Minute)
	p.settingsChanged = onChange
	p.mu.Unlock()
	openBrowser("http://" + address + "/settings?key=" + key)
}

func siteOrigin(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if !strings.Contains(value, "://") {
		value = "https://" + value
	}
	parsed, err := url.Parse(value)
	if err != nil || parsed.Scheme != "https" || parsed.User != nil || parsed.Host != parsed.Hostname() ||
		!validDomain(parsed.Host) || net.ParseIP(parsed.Host) != nil || (parsed.Path != "" && parsed.Path != "/") ||
		parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" {
		return ""
	}
	return "https://" + parsed.Host
}

// Caller holds the pairing lock. Revocation also invalidates pending approvals.
func (p *pairings) revokeSite(origin string) error {
	previous := maps.Clone(p.tokens)
	for token, site := range p.tokens {
		if site == origin {
			delete(p.tokens, token)
		}
	}
	if err := p.save(); err != nil {
		p.tokens = previous
		return err
	}
	for key, pending := range p.pending {
		if pending.Origin == origin {
			delete(p.pending, key)
		}
	}
	return nil
}

func (p *pairings) changeSettings(form url.Values) error {
	origin := siteOrigin(form.Get("site"))
	next := localSettings{Sites: maps.Clone(p.settings.Sites), Home: p.settings.Home}
	if next.Sites == nil {
		next.Sites = map[string]string{}
	}
	switch form.Get("action") {
	case "add":
		name := strings.TrimSpace(form.Get("name"))
		if origin == "" || name == "" || len([]rune(name)) > 60 || strings.ContainsFunc(name, unicode.IsControl) {
			return errors.New(desktopText("connector.enter_a_product_name_and_an_https_domain"))
		}
		if legacyDesign(origin) || next.Sites[origin] != "" {
			return errors.New(desktopText("connector.this_site_is_already_listed"))
		}
		if len(next.Sites) >= 64 {
			return errors.New(desktopText("connector.remove_an_existing_site_before_adding_another"))
		}
		next.Sites[origin] = name
	case "home":
		if form.Get("site") == "default" {
			next.Home = ""
		} else if next.Sites[origin] != "" {
			next.Home = origin
		} else {
			return errors.New(desktopText("connector.select_a_listed_site"))
		}
	case "remove", "disconnect":
		if origin == "" || (form.Get("action") == "remove" && next.Sites[origin] == "") {
			return errors.New(desktopText("connector.select_a_listed_site"))
		}
		if err := p.revokeSite(origin); err != nil {
			return err
		}
		if form.Get("action") == "disconnect" {
			return nil
		}
		delete(next.Sites, origin)
		if next.Home == origin {
			next.Home = ""
		}
	default:
		return errors.New(desktopText("connector.unknown_settings_action"))
	}
	if err := writeLocalJSON(p.settingsPath(), next); err != nil {
		return err
	}
	p.settings = next
	return nil
}

type settingsSite struct {
	Name, Origin         string
	Removable, Connected bool
}

func (p *pairings) serveSettings(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "same-origin")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
	w.Header().Set("X-Frame-Options", "DENY")
	if r.Method != http.MethodGet && (r.Method != http.MethodPost || r.Header.Get("Origin") != "http://"+address) {
		http.Error(w, desktopText("connector.open_settings_from_the_muty_connector_menu"), http.StatusForbidden)
		return
	}
	p.mu.Lock()
	key := r.URL.Query().Get("key")
	if p.settingsKey == "" || subtle.ConstantTimeCompare([]byte(key), []byte(p.settingsKey)) != 1 || time.Now().After(p.settingsUntil) {
		p.mu.Unlock()
		http.Error(w, desktopText("connector.open_settings_from_the_muty_connector_menu"), http.StatusForbidden)
		return
	}
	view := struct {
		Key, Home, Error, Lang string
		Sites                  []settingsSite
	}{Key: key, Lang: connectorLanguage(systemLocale())}
	if r.Method == http.MethodPost {
		r.Body = http.MaxBytesReader(w, r.Body, 4096)
		if err := r.ParseForm(); err != nil {
			view.Error = desktopText("connector.could_not_read_the_settings_request")
		} else if err = p.changeSettings(r.PostForm); err != nil {
			view.Error = err.Error()
			var fileError *os.PathError
			if errors.As(err, &fileError) {
				view.Error = desktopText("connector.could_not_save_settings")
			}
		} else {
			onChange := p.settingsChanged
			p.mu.Unlock()
			if onChange != nil {
				onChange()
			}
			http.Redirect(w, r, "/settings?key="+key, http.StatusSeeOther)
			return
		}
	}
	view.Home = p.settings.Home
	connected := map[string]bool{}
	for _, origin := range p.tokens {
		connected[origin] = true
	}
	origins := []string{appOrigin}
	if legacyAppOrigin != "" && legacyAppOrigin != appOrigin {
		origins = append(origins, legacyAppOrigin)
	}
	for _, origin := range origins {
		view.Sites = append(view.Sites, settingsSite{"Muty Design", origin, false, connected[origin]})
		delete(connected, origin)
	}
	var sites []settingsSite
	for origin, name := range p.settings.Sites {
		sites = append(sites, settingsSite{name, origin, true, connected[origin]})
		delete(connected, origin)
	}
	for origin := range connected {
		sites = append(sites, settingsSite{origin, origin, false, true})
	}
	sort.Slice(sites, func(i, j int) bool { return sites[i].Origin < sites[j].Origin })
	view.Sites = append(view.Sites, sites...)
	p.mu.Unlock()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_ = settingsPage.Execute(w, view)
}

var settingsPage = template.Must(template.New("settings").Funcs(template.FuncMap{"tr": connectorText}).Parse(`<!doctype html>
<html lang="{{.Lang}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{{tr .Lang "connector.connector_settings"}} · Muty Connector</title>
<style>
:root{font:14px Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color-scheme:light dark;--bg:#faf7f9;--card:#fff;--ink:#28232b;--muted:#6d6470;--line:#eae1e7;--rose:#b82050;--tint:#faeaf0}
@media(prefers-color-scheme:dark){:root{--bg:#19161c;--card:#241e27;--ink:#f3edf3;--muted:#c1b4c0;--line:#403541;--rose:#f7a1bd;--tint:#402534}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink)}main{max-width:680px;margin:auto;padding:24px}
header{display:flex;align-items:center;gap:13px;margin-bottom:20px}.brand{display:grid;place-items:center;width:44px;height:44px;background:var(--tint);color:var(--rose);border-radius:13px;flex:none}
h1,h2,p{margin:0}h1{font-size:22px;letter-spacing:-.5px}h2{font-size:14px}p,small{color:var(--muted);line-height:1.5}header p{margin-top:3px}
section{background:var(--card);border:1px solid var(--line);border-radius:15px;padding:15px 16px;margin-bottom:12px}
.site{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}.site:last-child{border:none;padding-bottom:0}
.site-info{flex:1;min-width:0}strong,small{display:block;overflow-wrap:anywhere}.state{font-size:11px;color:var(--muted)}.state.connected{color:var(--rose)}
.actions{display:flex;flex-wrap:wrap;gap:5px}button,input,select{font:inherit;color:var(--ink);border:1px solid var(--line);border-radius:8px;background:var(--card);min-height:34px;padding:6px 9px}
button{cursor:pointer;font-weight:550}button:hover{border-color:var(--rose);color:var(--rose)}.primary{background:#bd2152;color:white;border-color:transparent}.primary:hover{background:#a01d46;color:white}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--rose);outline-offset:2px}
.fields,.shortcut{display:flex;align-items:end;gap:8px;margin-top:10px}label{display:grid;min-width:0;flex:1;gap:5px;font-size:12px;color:var(--muted)}input,select{width:100%}section{box-shadow:0 1px 2px rgb(60 27 47 / .04)}.select-wrap{position:relative}.select-wrap select{appearance:none;padding-inline-end:38px}.select-wrap::after{content:"";position:absolute;pointer-events:none;inset-inline-end:16px;top:42%;width:7px;height:7px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:rotate(45deg)}.primary{box-shadow:0 2px 5px rgb(144 14 55 / .14)}section p{font-size:12px;margin-top:4px}
.error{border:1px solid var(--line);border-radius:10px;background:var(--tint);color:var(--rose);padding:10px;margin-bottom:12px}
@media(max-width:510px){main{padding:16px}.fields{flex-wrap:wrap}.fields label{min-width:140px}.site{flex-wrap:wrap}.actions{justify-content:flex-end}}
</style></head><body><main>
<header><span class="brand" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 28 28"><path d="M4 23V6a2 2 0 0 1 3.4-1.4L14 12l6.6-7.4A2 2 0 0 1 24 6v17M5 6l9 10 9-10" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg></span><div><h1>{{tr .Lang "connector.connector_settings"}}</h1><p>{{tr .Lang "connector.manage_website_access_to_your_local_ai_terminals"}}</p></div></header>
{{if .Error}}<p class="error" role="alert">{{.Error}}</p>{{end}}
<section><h2>{{tr .Lang "connector.allowed_websites"}}</h2>
{{range .Sites}}<div class="site"><div class="site-info"><strong>{{.Name}}</strong><small>{{.Origin}}</small></div>
<span class="state {{if .Connected}}connected{{end}}">{{if .Connected}}{{tr $.Lang "Connected"}}{{else}}{{tr $.Lang "Not connected"}}{{end}}</span>
{{if or .Connected .Removable}}<form method="post" action="/settings?key={{$.Key}}" class="actions"><input type="hidden" name="site" value="{{.Origin}}">{{if .Connected}}<button name="action" value="disconnect">{{tr $.Lang "Disconnect"}}</button>{{end}}{{if .Removable}}<button name="action" value="remove">{{tr $.Lang "Remove"}}</button>{{end}}</form>{{end}}</div>{{end}}
</section>
<section><h2>{{tr .Lang "connector.add_a_website"}}</h2><p>{{tr .Lang "connector.after_adding_it_here_connect_and_approve_from"}}</p>
<form class="fields" method="post" action="/settings?key={{.Key}}"><label>{{tr .Lang "connector.product_name"}}<input name="name" required maxlength="60"></label><label>{{tr .Lang "connector.https_domain"}}<input name="site" required placeholder="notes.example.com" autocapitalize="off" spellcheck="false"></label><button class="primary" name="action" value="add">{{tr .Lang "connector.add_website"}}</button></form></section>
<section><h2>{{tr .Lang "connector.menu_shortcut"}}</h2><form class="shortcut" method="post" action="/settings?key={{.Key}}"><label>{{tr .Lang "connector.website_to_open"}}<span class="select-wrap"><select name="site"><option value="default">Muty Design</option>{{range .Sites}}{{if .Removable}}<option value="{{.Origin}}" {{if eq .Origin $.Home}}selected{{end}}>{{.Name}} ({{.Origin}})</option>{{end}}{{end}}</select></span></label><button name="action" value="home">{{tr .Lang "connector.save"}}</button></form></section>
</main></body></html>`))
