package main

import (
	"fmt"
	"html/template"
	"net/http"
	"net/url"
	"strings"
)

type authorizationView struct {
	AppName, Lang, Theme, Accent, DarkAccent, AccentInk                 string
	Text                                                                []string
	Title, Detail, Action, CSRF, Nonce, State, Token, Origin, ReturnURL string
	Consent, Success, Manual                                            bool
}

var authorizationMessages = map[string][]string{
	"en": {"Connect your local AI", "Use the AI terminals on this computer to create with {app}.", "THIS COMPUTER", "Local AI connector", "Generate and research", "{app} can send your requests to your signed-in AI terminals.", "Your login stays here", "Terminal credentials stay on this computer. Usage follows the terminal’s account.", "Allow connection", "Cancel", "You can disconnect at any time in model settings.", "Connected", "You’re ready to create. This window will close automatically.", "Return to {app}", "Connection not completed", "Return to model settings and connect again.", "This link has expired", "The request is no longer valid. Start a new connection from {app}.", "Could not save connection", "Check that the connector can save files in your account, then try again.", "Too many connection requests", "Wait a moment, then connect again from {app}.", "APPROVAL REQUIRED", "You choose when to connect."},
	"zh": {"连接本机 AI", "使用这台电脑上的 AI 终端，在 {app} 里继续创作。", "这台电脑", "本机 AI 连接器", "生成内容与检索资料", "允许 {app} 将创作请求交给你已登录的 AI 终端。", "登录凭据留在本机", "不会将终端的登录凭据传给网页，使用量计入对应终端账号。", "允许连接", "暂不连接", "可随时在模型设置中断开连接。", "连接成功", "现在可以继续创作了，此窗口将自动关闭。", "返回 {app}", "连接尚未完成", "请返回模型设置，重新发起连接。", "连接请求已过期", "此请求已失效，请从 {app} 重新发起连接。", "暂时无法保存连接", "请检查连接器是否能够保存文件，然后重试。", "连接请求过多", "请稍后从 {app} 重新连接。", "等待你的确认", "由你决定是否连接这台电脑。"},
	"de": {"Lokale KI verbinden", "Nutzen Sie die KI-Terminals auf diesem Computer mit {app}.", "DIESER COMPUTER", "Lokaler KI-Connector", "Erstellen und recherchieren", "{app} kann Anfragen an Ihre angemeldeten KI-Terminals senden.", "Ihre Anmeldung bleibt hier", "Die Zugangsdaten bleiben auf diesem Computer. Die Nutzung zählt zum jeweiligen Konto.", "Verbindung erlauben", "Abbrechen", "Sie können die Verbindung in den Modelleinstellungen trennen.", "Verbunden", "Sie können jetzt loslegen. Dieses Fenster wird automatisch geschlossen.", "Zurück zu {app}", "Verbindung nicht abgeschlossen", "Kehren Sie zu den Modelleinstellungen zurück und verbinden Sie erneut.", "Anfrage abgelaufen", "Starten Sie eine neue Verbindung in {app}.", "Verbindung konnte nicht gespeichert werden", "Prüfen Sie, ob der Connector Dateien speichern kann, und versuchen Sie es erneut.", "Zu viele Verbindungsanfragen", "Warten Sie einen Moment und versuchen Sie es erneut.", "BESTÄTIGUNG ERFORDERLICH", "Sie entscheiden, wann eine Verbindung hergestellt wird."},
	"es": {"Conectar tu IA local", "Usa los terminales de IA de este equipo para crear en {app}.", "ESTE EQUIPO", "Conector de IA local", "Crear e investigar", "{app} podrá enviar solicitudes a los terminales donde has iniciado sesión.", "Tu sesión se queda aquí", "Las credenciales permanecen en este equipo. El uso corresponde a la cuenta del terminal.", "Permitir conexión", "Cancelar", "Puedes desconectar en cualquier momento desde los ajustes de modelos.", "Conectado", "Ya puedes seguir creando. Esta ventana se cerrará automáticamente.", "Volver a {app}", "Conexión no completada", "Vuelve a los ajustes de modelos y conecta de nuevo.", "La solicitud ha caducado", "Inicia una nueva conexión desde {app}.", "No se pudo guardar la conexión", "Comprueba que el conector pueda guardar archivos y vuelve a intentarlo.", "Demasiadas solicitudes", "Espera un momento y vuelve a conectar desde {app}.", "ESPERANDO TU AUTORIZACIÓN", "Tú decides cuándo conectar este equipo."},
	"fr": {"Connecter votre IA locale", "Créez dans {app} avec les terminaux IA de cet ordinateur.", "CET ORDINATEUR", "Connecteur IA local", "Créer et rechercher", "{app} pourra envoyer vos demandes aux terminaux IA déjà connectés.", "Vos identifiants restent ici", "Les identifiants restent sur cet ordinateur. L’utilisation est liée au compte du terminal.", "Autoriser la connexion", "Annuler", "Vous pouvez vous déconnecter à tout moment dans les paramètres des modèles.", "Connecté", "Vous pouvez poursuivre votre création. Cette fenêtre se fermera automatiquement.", "Retour à {app}", "Connexion non terminée", "Revenez aux paramètres des modèles et reconnectez-vous.", "La demande a expiré", "Lancez une nouvelle connexion depuis {app}.", "Impossible d’enregistrer la connexion", "Vérifiez que le connecteur peut enregistrer des fichiers, puis réessayez.", "Trop de demandes", "Patientez un instant, puis reconnectez-vous depuis {app}.", "AUTORISATION REQUISE", "Vous choisissez quand connecter cet ordinateur."},
	"ja": {"ローカル AI に接続", "このパソコンの AI 端末を使って、{app} で制作を続けます。", "このパソコン", "ローカル AI コネクター", "生成とウェブ検索", "ログイン済みの AI 端末に制作リクエストを送信します。", "ログイン情報はこのパソコンに保存", "端末のログイン情報をウェブページに渡すことはありません。使用量は端末のアカウントに計上されます。", "接続を許可", "キャンセル", "モデル設定からいつでも接続を解除できます。", "接続しました", "制作を続けられます。この画面は自動的に閉じます。", "{app} に戻る", "接続が完了していません", "モデル設定に戻り、再接続してください。", "接続リクエストの有効期限切れ", "{app} から新しい接続を開始してください。", "接続を保存できません", "コネクターがファイルを保存できるか確認し、再試行してください。", "接続リクエストが多すぎます", "しばらくしてから {app} で再接続してください。", "確認をお待ちしています", "このパソコンへの接続はご自身で決められます。"},
}

var authorizationPage = template.Must(template.New("authorization").Funcs(template.FuncMap{"tr": connectorText}).Parse(`<!doctype html><html lang="{{.Lang}}" data-theme="{{.Theme}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{{.Title}} · Muty Connector</title><style>:root{--light-accent:{{.Accent}};--dark-accent:{{.DarkAccent}};--accent-ink:{{.AccentInk}}}
:root{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB",sans-serif;color:#27242b;background:#f8f8fa;--surface:#fff;--ink:#27242b;--muted:#77717c;--line:#eeebef;--accent:var(--light-accent);color-scheme:light}
:root[data-theme=dark]{color-scheme:dark;background:#19171d;--surface:#231f28;--ink:#f4eff7;--muted:#b6adbd;--line:#3b3443;--accent:var(--dark-accent)}
*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;padding:28px 24px;color:var(--ink);background:radial-gradient(ellipse at 10% 0%,color-mix(in srgb,var(--accent) 7%,transparent),transparent 65%)}
main{width:100%;max-width:440px}header{display:flex;align-items:center;gap:10px;font-size:17px;font-weight:700;letter-spacing:-.5px;margin-bottom:30px}.brand{width:27px;height:27px;color:var(--accent)}
.kicker{color:var(--accent);font-size:11px;font-weight:650;letter-spacing:1.2px;margin:0 0 12px}.heading{font-size:29px;line-height:1.3;letter-spacing:-.8px;margin:0 0 12px;font-weight:700}.description{color:var(--muted);font-size:14px;line-height:1.75;margin:0 0 24px}
.device{display:flex;align-items:center;gap:14px;border:1px solid var(--line);border-radius:15px;background:var(--surface);padding:17px 18px;margin-bottom:24px}.device-icon{width:42px;height:42px;display:grid;place-items:center;border-radius:11px;background:color-mix(in srgb,var(--accent) 9%,var(--surface));color:var(--accent)}svg{display:block}.device strong{display:block;font-size:14px;line-height:1.5}.device small{display:block;color:var(--muted);font-size:11px;letter-spacing:.9px;margin-bottom:3px}.status{margin-inline-start:auto;width:7px;height:7px;border-radius:50%;background:var(--accent)}
.features{display:grid;gap:18px;margin-bottom:28px}.feature{display:grid;grid-template-columns:20px 1fr;column-gap:12px}.feature svg{color:var(--accent);margin-top:2px}.feature strong{font-size:13px;line-height:1.6;font-weight:600}.feature p{font-size:12px;line-height:1.7;color:var(--muted);margin:4px 0 0}
.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}.button{width:100%;min-height:45px;border-radius:11px;font:inherit;font-size:13px;font-weight:600;border:1px solid var(--line);background:var(--surface);color:var(--ink);cursor:pointer;padding:10px 12px}.button.primary{background:var(--accent);border-color:transparent;color:var(--accent-ink,#fff)}.button:hover{filter:brightness(.96)}.button:focus-visible{outline:3px solid color-mix(in srgb,var(--accent) 40%,transparent);outline-offset:3px}
footer{display:flex;justify-content:center;align-items:flex-start;gap:6px;font-size:11px;color:var(--muted);line-height:1.6;margin-top:17px;text-align:center}footer svg{flex:none;margin-top:1px}.notice-icon{width:52px;height:52px;display:grid;place-items:center;border-radius:16px;background:color-mix(in srgb,var(--accent) 10%,var(--surface));color:var(--accent);margin-bottom:24px}.notice .button{margin-top:8px}.notice .description{min-height:46px}.notice footer{justify-content:flex-start;text-align:start}
@media(max-width:380px){body{padding:24px 18px}.heading{font-size:25px}.actions{grid-template-columns:1fr}.features{gap:14px}}@media(prefers-reduced-motion:no-preference){main{animation:appear .18s ease-out}@keyframes appear{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}}
</style></head><body><main class="{{if not .Consent}}notice{{end}}"><header><svg class="brand" aria-hidden="true" viewBox="0 0 28 28"><path d="M4 23V6a2 2 0 0 1 3.4-1.4L14 12l6.6-7.4A2 2 0 0 1 24 6v17M5 6l9 10 9-10" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Muty Connector</span></header>
{{if .Consent}}<p class="kicker">{{index .Text 22}}</p><h1 class="heading">{{.Title}}</h1><p class="description">{{.Detail}}</p>
<div class="device"><span class="device-icon"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8M12 16v5"/></svg></span><div><strong>{{.AppName}}</strong><small>{{.Origin}}</small>{{if .Manual}}<small>{{tr .Lang "connector.added_on_this_computer"}}</small>{{end}}</div><span class="status" aria-hidden="true"></span></div>
<div class="features"><div class="feature"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4Z"/></svg><div><strong>{{index .Text 4}}</strong><p>{{index .Text 5}}</p></div></div><div class="feature"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/></svg><div><strong>{{index .Text 6}}</strong><p>{{index .Text 7}}</p></div></div></div>
<form method="post" action="{{.Action}}"><input type="hidden" name="approval" value="{{.CSRF}}"><div class="actions"><button class="button" type="button" data-return>{{index .Text 9}}</button><button class="button primary" type="submit">{{index .Text 8}} →</button></div></form><footer><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><span>{{index .Text 10}}</span></footer>
{{else}}<div class="notice-icon"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">{{if .Success}}<path d="m5 12 4 4L19 6"/>{{else}}<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v1"/>{{end}}</svg></div><h1 class="heading">{{.Title}}</h1><p class="description" role="status">{{.Detail}}</p><button class="button primary" data-return>{{index .Text 13}} →</button><footer>{{index .Text 23}}</footer>{{end}}
<script nonce="{{.Nonce}}">document.querySelectorAll('[data-return]').forEach(button=>button.addEventListener('click',()=>{if(window.opener&&!window.opener.closed){window.close()}else{window.location.href={{.ReturnURL}}}}));{{if .Success}}if(window.opener&&!window.opener.closed){window.opener.postMessage({type:"muty-connector-authorized",state:{{.State}},token:{{.Token}}},{{.Origin}});window.close();}{{end}}</script></main></body></html>`))

func authorizationAppearance(r *http.Request) authorizationView {
	lang := strings.ToLower(strings.Split(r.URL.Query().Get("lang"), "-")[0])
	if _, ok := authorizationMessages[lang]; !ok {
		lang = strings.ToLower(strings.Split(strings.Split(r.Header.Get("Accept-Language"), ",")[0], "-")[0])
		if _, ok := authorizationMessages[lang]; !ok {
			lang = "en"
		}
	}
	if locale := systemLocale(); locale != "" {
		lang = connectorLanguage(locale)
	}
	theme := "light"
	if r.URL.Query().Get("theme") == "dark" {
		theme = "dark"
	}
	palettes := map[string][2]string{"rose": {"#d32b59", "#f49bb9"}, "coral": {"#ba452f", "#f5a693"}, "amber": {"#94600c", "#e8c277"}, "olive": {"#586e20", "#bfce8b"}, "teal": {"#08796d", "#8ad9cb"}, "sky": {"#286eac", "#94c6ef"}, "ocean": {"#2263bb", "#9bbfeb"}, "indigo": {"#5946c4", "#b9aff5"}, "plum": {"#8e3ba7", "#d9a9e8"}}
	accent := r.URL.Query().Get("accent")
	colors, ok := palettes[accent]
	if !ok {
		accent = "rose"
		colors = palettes[accent]
	}
	ink := "#fff"
	if theme == "dark" {
		ink = "#201c27"
	}
	query := url.Values{"lang": {lang}, "theme": {theme}, "accent": {accent}}
	view := authorizationView{Lang: lang, Theme: theme, Accent: colors[0], DarkAccent: colors[1], AccentInk: ink, Text: append([]string(nil), authorizationMessages[lang]...), Action: "/authorize?" + query.Encode(), ReturnURL: appOrigin + "/design?connect=local"}
	view.setApplication("Muty Connector", "")
	return view
}
func (v *authorizationView) setApplication(name, origin string) {
	v.AppName = name
	v.Origin = origin
	if origin != "" && !legacyDesign(origin) {
		v.ReturnURL = origin
	}
	for i, message := range authorizationMessages[v.Lang] {
		v.Text[i] = strings.ReplaceAll(message, "{app}", name)
	}
}
func renderAuthorization(w http.ResponseWriter, status int, view authorizationView) {
	nonce, err := randomSecret()
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	view.Nonce = nonce
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", fmt.Sprintf("default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-%s'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", nonce))
	w.WriteHeader(status)
	_ = authorizationPage.Execute(w, view)
}
func authorizationError(w http.ResponseWriter, r *http.Request, status int, title, detail int) {
	view := authorizationAppearance(r)
	view.Title = view.Text[title]
	view.Detail = view.Text[detail]
	renderAuthorization(w, status, view)
}
