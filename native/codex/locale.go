package main

import (
	"fmt"
	"strings"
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
var connectorTranslations = map[string][6]string{
	"connector.login_startup_settings": {"Login Startup Settings…", "登录启动设置…", "Réglages de démarrage…", "Anmeldeeinstellungen…", "ログイン時の起動設定…", "Ajustes de inicio…"},
	"connector.starting":               {"Starting…", "正在启动…", "Démarrage…", "Wird gestartet…", "起動中…", "Iniciando…"},
	"connector.ready":                  {"Ready", "就绪", "Prêt", "Bereit", "準備完了", "Listo"},
	"connector.unavailable":            {"Unavailable", "不可用", "Indisponible", "Nicht verfügbar", "利用できません", "No disponible"},
	"connector.open_s":                 {"Open %s", "打开 %s", "Ouvrir %s", "%s öffnen", "%s を開く", "Abrir %s"},
	"connector.settings":               {"Settings…", "设置…", "Réglages…", "Einstellungen…", "設定…", "Ajustes…"},
	"connector.quit_muty_connector":    {"Quit Muty Connector", "退出 Muty Connector", "Quitter Muty Connector", "Muty Connector beenden", "Muty Connector を終了", "Salir de Muty Connector"},
	"connector.connector_settings":     {"Connector settings", "连接器设置", "Réglages du connecteur", "Connector-Einstellungen", "コネクター設定", "Ajustes del conector"},
	"connector.manage_website_access_to_your_local_ai_terminals":    {"Manage website access to your local AI terminals.", "管理可以连接本机 AI 终端的网站。", "Gérez l’accès des sites à vos terminaux IA locaux.", "Verwalten Sie den Zugriff von Websites auf Ihre lokalen KI-Terminals.", "ローカル AI 端末へのサイトのアクセスを管理します。", "Gestiona el acceso de los sitios a tus terminales de IA locales."},
	"connector.allowed_websites":                                    {"Allowed websites", "已允许的网站", "Sites autorisés", "Zugelassene Websites", "許可済みサイト", "Sitios permitidos"},
	"connector.connected":                                           {"Connected", "已连接", "Connecté", "Verbunden", "接続済み", "Conectado"},
	"connector.not_connected":                                       {"Not connected", "未连接", "Non connecté", "Nicht verbunden", "未接続", "Sin conectar"},
	"connector.disconnect":                                          {"Disconnect", "断开连接", "Déconnecter", "Trennen", "接続を解除", "Desconectar"},
	"connector.remove":                                              {"Remove", "移除", "Supprimer", "Entfernen", "削除", "Eliminar"},
	"connector.add_a_website":                                       {"Add a website", "添加网站", "Ajouter un site", "Website hinzufügen", "サイトを追加", "Añadir un sitio"},
	"connector.after_adding_it_here_connect_and_approve_from":       {"After adding it here, connect and approve from the website.", "添加后，请回到该网站发起连接并确认授权。", "Après l’ajout, lancez la connexion depuis le site et confirmez l’accès.", "Starten und bestätigen Sie anschließend die Verbindung auf der Website.", "追加後、サイトから接続を開始して許可してください。", "Después de añadirlo, inicia y autoriza la conexión desde el sitio."},
	"connector.product_name":                                        {"Product name", "产品名称", "Nom du produit", "Produktname", "製品名", "Nombre del producto"},
	"connector.https_domain":                                        {"HTTPS domain", "HTTPS 域名", "Domaine HTTPS", "HTTPS-Domain", "HTTPS ドメイン", "Dominio HTTPS"},
	"connector.add_website":                                         {"Add website", "添加网站", "Ajouter le site", "Website hinzufügen", "サイトを追加", "Añadir sitio"},
	"connector.menu_shortcut":                                       {"Menu shortcut", "菜单快捷方式", "Raccourci du menu", "Menüverknüpfung", "メニューのショートカット", "Acceso directo del menú"},
	"connector.website_to_open":                                     {"Website to open", "要打开的网站", "Site à ouvrir", "Zu öffnende Website", "開くサイト", "Sitio que se abrirá"},
	"connector.save":                                                {"Save", "保存", "Enregistrer", "Speichern", "保存", "Guardar"},
	"connector.open_settings_from_the_muty_connector_menu":          {"Open Settings from the Muty Connector menu.", "请从 Muty Connector 菜单打开设置。", "Ouvrez les réglages depuis le menu de Muty Connector.", "Öffnen Sie die Einstellungen über das Menü von Muty Connector.", "Muty Connector のメニューから設定を開いてください。", "Abre Ajustes desde el menú de Muty Connector."},
	"connector.could_not_read_the_settings_request":                 {"Could not read the settings request.", "无法读取设置请求。", "Impossible de lire la demande.", "Einstellungsanfrage konnte nicht gelesen werden.", "設定のリクエストを読み込めませんでした。", "No se pudo leer la solicitud de ajustes."},
	"connector.could_not_save_settings":                             {"Could not save settings.", "无法保存设置。", "Impossible d’enregistrer les réglages.", "Einstellungen konnten nicht gespeichert werden.", "設定を保存できませんでした。", "No se pudieron guardar los ajustes."},
	"connector.enter_a_product_name_and_an_https_domain":            {"Enter a product name and an HTTPS domain, such as notes.example.com.", "请输入产品名称和 HTTPS 域名，例如 notes.example.com。", "Saisissez un nom de produit et un domaine HTTPS, par exemple notes.example.com.", "Geben Sie einen Produktnamen und eine HTTPS-Domain ein, etwa notes.example.com.", "製品名と HTTPS ドメイン（例 notes.example.com）を入力してください。", "Introduce un nombre de producto y un dominio HTTPS, como notes.example.com."},
	"connector.this_site_is_already_listed":                         {"This site is already listed.", "该网站已在列表中。", "Ce site figure déjà dans la liste.", "Diese Website steht bereits in der Liste.", "このサイトはすでに登録されています。", "Este sitio ya está en la lista."},
	"connector.remove_an_existing_site_before_adding_another":       {"Remove an existing site before adding another.", "请先移除一个已有网站。", "Supprimez un site avant d’en ajouter un autre.", "Entfernen Sie zuerst eine bestehende Website.", "別のサイトを追加する前に既存のサイトを削除してください。", "Elimina un sitio antes de añadir otro."},
	"connector.select_a_listed_site":                                {"Select a listed site.", "请选择列表中的网站。", "Sélectionnez un site de la liste.", "Wählen Sie eine Website aus der Liste.", "一覧からサイトを選んでください。", "Selecciona un sitio de la lista."},
	"connector.unknown_settings_action":                             {"Unknown settings action.", "无法识别此设置操作。", "Action de réglage inconnue.", "Unbekannte Einstellungsaktion.", "不明な設定操作です。", "Acción de ajustes desconocida."},
	"connector.added_on_this_computer":                              {"Added on this computer", "本机手动添加", "Ajouté sur cet ordinateur", "Auf diesem Computer hinzugefügt", "このパソコンで手動追加", "Añadido en este equipo"},
	"connector.website_not_allowed":                                 {"Website not allowed", "此网站尚未获准连接", "Site non autorisé", "Website nicht zugelassen", "サイトが許可されていません", "Sitio no permitido"},
	"connector.if_you_trust_this_website_add_its_domain":            {"If you trust this website, add its domain in Settings from the Muty Connector menu, then start the connection again.", "如果你信任这个网站，请从 Muty Connector 菜单打开设置，添加域名后重新发起连接。", "Si vous faites confiance à ce site, ajoutez son domaine dans les réglages de Muty Connector, puis relancez la connexion.", "Wenn Sie dieser Website vertrauen, fügen Sie ihre Domain in den Einstellungen von Muty Connector hinzu und verbinden Sie sich erneut.", "信頼できるサイトなら、Muty Connector の設定でドメインを追加して再接続してください。", "Si confías en este sitio, añade su dominio en Ajustes de Muty Connector y vuelve a conectar."},
	"connector.check_for_updates":                                   {"Check for Updates…", "检查更新…", "Rechercher des mises à jour…", "Nach Updates suchen…", "アップデートを確認…", "Buscar actualizaciones…"},
	"connector.checking_for_updates":                                {"Checking for Updates…", "正在检查更新…", "Recherche de mises à jour…", "Suche nach Updates…", "アップデートを確認中…", "Buscando actualizaciones…"},
	"connector.open_download_page":                                  {"Open Download Page", "打开下载页面", "Ouvrir la page de téléchargement", "Downloadseite öffnen", "ダウンロードページを開く", "Abrir la página de descarga"},
	"connector.opening_installer":                                   {"Opening Installer…", "正在打开安装器…", "Ouverture du programme d’installation…", "Installationsprogramm wird geöffnet…", "インストーラを開いています…", "Abriendo el instalador…"},
	"connector.open_the_download_page_to_install_the_update":        {"Open the download page to install the update manually?", "要打开下载页面，手动安装更新吗？", "Ouvrir la page de téléchargement pour installer la mise à jour manuellement ?", "Downloadseite öffnen und das Update manuell installieren?", "ダウンロードページを開いて手動で更新しますか？", "¿Abrir la página de descarga para instalar la actualización manualmente?"},
	"connector.downloading_update":                                  {"Downloading Update…", "正在下载更新…", "Téléchargement de la mise à jour…", "Update wird geladen…", "アップデートをダウンロード中…", "Descargando actualización…"},
	"connector.update_available_s":                                  {"Update Available · %s", "有可用更新 · %s", "Mise à jour disponible · %s", "Update verfügbar · %s", "アップデートあり · %s", "Actualización disponible · %s"},
	"connector.couldn_t_check_for_updates":                          {"Couldn’t Check for Updates", "暂时无法检查更新", "Impossible de rechercher les mises à jour", "Suche nach Updates fehlgeschlagen", "アップデートを確認できません", "No se pudieron buscar actualizaciones"},
	"connector.try_again_in_a_moment":                               {"Try again in a moment.", "请稍后重试。", "Réessayez dans un instant.", "Versuchen Sie es gleich noch einmal.", "しばらくしてから再試行してください。", "Vuelve a intentarlo en un momento."},
	"connector.muty_connector_is_up_to_date":                        {"Muty Connector Is Up to Date", "已是最新版本", "Muty Connector est à jour", "Muty Connector ist auf dem neuesten Stand", "Muty Connector は最新です", "Muty Connector está actualizado"},
	"connector.installed_version_s":                                 {"Installed version %s", "当前版本 %s", "Version installée %s", "Installierte Version %s", "インストール済みバージョン %s", "Versión instalada %s"},
	"connector.muty_connector_s_is_available":                       {"Muty Connector %s Is Available", "Muty Connector %s 已发布", "Muty Connector %s est disponible", "Muty Connector %s ist verfügbar", "Muty Connector %s が利用可能です", "Muty Connector %s está disponible"},
	"connector.installed_version_s_download_and_install_the_update": {"Installed version %s. Download and install the update?", "当前版本 %s。要下载并安装更新吗？", "Version installée %s. Télécharger et installer la mise à jour ?", "Installierte Version %s. Update herunterladen und installieren?", "インストール済みバージョンは %s です。アップデートしますか？", "Versión instalada %s. ¿Descargar e instalar la actualización?"},
	"connector.a_task_is_running":                                   {"A Task Is Running", "有任务正在运行", "Une tâche est en cours", "Eine Aufgabe läuft", "タスクを実行中です", "Hay una tarea en curso"},
	"connector.try_updating_when_your_current_task_is_finished":     {"Try updating when your current task is finished.", "请等当前任务完成后再更新。", "Réessayez une fois la tâche terminée.", "Versuchen Sie es nach Abschluss der Aufgabe erneut.", "タスクが完了してから再試行してください。", "Inténtalo de nuevo cuando termine la tarea."},
	"connector.couldn_t_open_the_update":                            {"Couldn’t Open the Update", "暂时无法安装更新", "Impossible d’ouvrir la mise à jour", "Update konnte nicht geöffnet werden", "アップデートを開けません", "No se pudo abrir la actualización"},
	"connector.check_your_connection_and_available_disk_space_then": {"Check your connection and available disk space, then try again.", "请检查网络和可用磁盘空间后重试。", "Vérifiez votre connexion et l’espace disque, puis réessayez.", "Prüfen Sie Verbindung und freien Speicherplatz und versuchen Sie es erneut.", "接続と空き容量を確認して再試行してください。", "Comprueba la conexión y el espacio en disco y vuelve a intentarlo."},
	"connector.download_and_install":                                {"Download and Install…", "下载并安装…", "Télécharger et installer…", "Laden und installieren…", "ダウンロードしてインストール…", "Descargar e instalar…"},
	"connector.later":                                               {"Later", "稍后", "Plus tard", "Später", "後で", "Más tarde"},
	"connector.ok":                                                  {"OK", "好", "OK", "OK", "OK", "Aceptar"},
	"connector.welcome_to_muty_connector":                           {"Welcome to Muty Connector", "欢迎使用 Muty Connector", "Bienvenue dans Muty Connector", "Willkommen bei Muty Connector", "Muty Connector へようこそ", "Te damos la bienvenida a Muty Connector"},
	"connector.change_this_later_from_login_startup_settings_in":    {"Change this later from Login Startup Settings in the Connector menu.", "稍后可从 Connector 菜单的「登录启动设置…」更改。", "Vous pouvez modifier ce choix depuis les réglages de démarrage du menu du connecteur.", "Sie können die Auswahl später über die Anmeldeeinstellungen im Connector-Menü ändern.", "後で Connector メニューの「ログイン時の起動設定…」から変更できます。", "Puedes cambiar esta opción desde Ajustes de inicio en el menú del conector."},
	"connector.start_muty_connector_when_i_sign_in":                 {"Start Muty Connector when I sign in", "登录电脑时启动 Muty Connector", "Lancer Muty Connector à l’ouverture de session", "Muty Connector bei der Anmeldung starten", "ログイン時に Muty Connector を起動", "Iniciar Muty Connector al iniciar sesión"},
	"connector.continue":                                            {"Continue", "继续", "Continuer", "Weiter", "続ける", "Continuar"},
	"connector.could_not_change_the_sign_in_startup_setting":        {"Could not change the sign-in startup setting.", "无法更改登录启动设置。", "Impossible de modifier le réglage de démarrage.", "Die Anmeldeeinstellung konnte nicht geändert werden.", "ログイン時の起動設定を変更できませんでした。", "No se pudo cambiar el ajuste de inicio automático."},
}
