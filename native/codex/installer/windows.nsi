Unicode true
RequestExecutionLevel user
Name "Muty Connector"
Icon "..\icons\menu.ico"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Muty Design\Connector"
SetCompressor /SOLID lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductName" "Muty Connector"
Page components
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MutyConnector"
!define STARTUP_NAME "MutyConnector"
!define STARTUP_RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define STARTUP_APPROVAL "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
Var StartupBlocked
Section "Muty Connector" App
 SectionIn RO
 SetOutPath "$INSTDIR"
 ClearErrors
 File "/oname=Muty Connector.exe" "${BINARY}"
 IfErrors 0 +3
 MessageBox MB_OK "Quit Muty Connector from the system tray and run setup again."
 Abort
 File "/oname=Muty.ico" "..\icons\menu.ico"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateShortcut "$SMPROGRAMS\Muty Connector.lnk" "$INSTDIR\Muty Connector.exe" "" "$INSTDIR\Muty.ico"
 WriteRegStr HKCU "${KEY}" "DisplayName" "Muty Connector"
 WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
 WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Muty.ico"
 WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Start Muty Connector when I sign in" Startup
SectionEnd
Function .onInit
 StrCpy $StartupBlocked 0
 ReadRegStr $0 HKCU "${KEY}" "UninstallString"
 StrCmp $0 "" check_approval
 ReadRegStr $0 HKCU "${STARTUP_RUN}" "${STARTUP_NAME}"
 StrCmp $0 "" 0 check_approval
 SectionSetFlags ${Startup} 0
 check_approval:
 # Windows Settings can disable startup without removing the Run entry.
 System::Alloc 12
 Pop $1
 StrCmp $1 0 done
 System::Call 'advapi32::RegGetValueW(p 0x80000001, w "${STARTUP_APPROVAL}", w "${STARTUP_NAME}", i 0x00000008, p 0, p r1, *i 12 r4) i.r2'
 StrCmp $2 0 0 free
 IntCmp $4 4 0 free 0
 System::Call '*$1(i .r3)'
 IntOp $StartupBlocked $3 & 1
 StrCmp $StartupBlocked 1 0 free
 SectionSetFlags ${Startup} 0
 free:
 System::Free $1
 done:
FunctionEnd
Function .onInstSuccess
 SectionGetFlags ${Startup} $0
 IntOp $0 $0 & 1
 StrCmp $0 0 disable_startup
 WriteRegStr HKCU "${STARTUP_RUN}" "${STARTUP_NAME}" '"$INSTDIR\Muty Connector.exe"'
 StrCmp $StartupBlocked 1 0 launch
 DeleteRegValue HKCU "${STARTUP_APPROVAL}" "${STARTUP_NAME}"
 Goto launch
 disable_startup:
 DeleteRegValue HKCU "${STARTUP_RUN}" "${STARTUP_NAME}"
 launch:
 Exec '"$INSTDIR\Muty Connector.exe"'
FunctionEnd
Section "Uninstall"
 ClearErrors
 Delete "$INSTDIR\Muty Connector.exe"
 IfErrors 0 +3
 MessageBox MB_OK "Quit Muty Connector from the system tray and try again."
 Abort
 DeleteRegValue HKCU "${STARTUP_RUN}" "${STARTUP_NAME}"
 DeleteRegValue HKCU "${STARTUP_APPROVAL}" "${STARTUP_NAME}"
 DeleteRegKey HKCU "${KEY}"
 Delete "$SMPROGRAMS\Muty Connector.lnk"
 Delete "$INSTDIR\Muty.ico"
 Delete "$INSTDIR\Uninstall.exe"
 Delete "$APPDATA\Muty Design\connector\connections.json"
 RMDir "$INSTDIR"
SectionEnd
