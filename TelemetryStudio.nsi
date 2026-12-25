Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
Var UpgradePid
!include "x64.nsh"
!include "WinVer.nsh"

!define PRODUCT "Telemetry Studio"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\TelemetryStudio"

Name "${PRODUCT} ${RELEASE_VERSION}"
OutFile "${SETUP_EXE}"
InstallDir "$LOCALAPPDATA\Programs\Telemetry Studio"
InstallDirRegKey HKCU "${UNINSTALL_KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID zlib
VIProductVersion "${RELEASE_VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "FileDescription" "${PRODUCT} Setup"
VIAddVersionKey "FileVersion" "${RELEASE_VERSION}"
VIAddVersionKey "ProductVersion" "${RELEASE_VERSION}"
VIAddVersionKey "LegalCopyright" "Telemetry Studio"

!define MUI_ICON "telemetry.ico"
!define MUI_UNICON "telemetry.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\TelemetryStudio.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
    ${GetParameters} $0
    ${GetOptions} $0 "/UPDATE=" $UpgradePid
    ${If} $UpgradePid != ""
        IntOp $1 $UpgradePid + 0
        System::Call 'kernel32::OpenProcess(i 0x100000, i 0, i r1) p.r2'
        ${If} $2 != 0
            System::Call 'kernel32::WaitForSingleObject(p r2, i 30000) i.r3'
            System::Call 'kernel32::CloseHandle(p r2)'
            ${If} $3 != 0
                Abort
            ${EndIf}
        ${EndIf}
    ${EndIf}
    ${IfNot} ${IsNativeAMD64}
        MessageBox MB_ICONSTOP "Telemetry Studio requires Windows on an x64 processor."
        Abort
    ${EndIf}
    ${IfNot} ${AtLeastWin10}
    ${OrIfNot} ${AtLeastBuild} 17763
        MessageBox MB_ICONSTOP "Telemetry Studio requires Windows 10 version 1809 or later."
        Abort
    ${EndIf}
    SetShellVarContext current
FunctionEnd

Section "Telemetry Studio"
    SetShellVarContext current
    IfFileExists "$INSTDIR\TelemetryStudio.install" install
    ClearErrors
    FindFirst $0 $1 "$INSTDIR\*"
    IfErrors install
    check_next:
        StrCmp $1 "." skip_entry
        StrCmp $1 ".." skip_entry invalid
    skip_entry:
        ClearErrors
        FindNext $0 $1
        IfErrors empty check_next
    empty:
        FindClose $0
        Goto install
    invalid:
        FindClose $0
        MessageBox MB_ICONSTOP "Choose an empty folder or an existing Telemetry Studio installation."
        Abort
    install:
    SetOutPath "$INSTDIR"
    Delete "$INSTDIR\_internal\season-data.js"
    File /r "${APP_FILES}\*"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    FileOpen $0 "$INSTDIR\TelemetryStudio.install" w
    FileWrite $0 "${RELEASE_VERSION}"
    FileClose $0
    CreateShortCut "$SMPROGRAMS\Telemetry Studio.lnk" "$INSTDIR\TelemetryStudio.exe"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${PRODUCT}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${RELEASE_VERSION}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${PRODUCT}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\TelemetryStudio.exe"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
    ${If} $UpgradePid != ""
        Exec '"$INSTDIR\TelemetryStudio.exe"'
    ${EndIf}
SectionEnd

Section "Uninstall"
    SetShellVarContext current
    !include "${UNINSTALL_FILES}"
    Delete "$INSTDIR\TelemetryStudio.install"
    Delete "$INSTDIR\Uninstall.exe"
    Delete "$SMPROGRAMS\Telemetry Studio.lnk"
    DeleteRegKey HKCU "${UNINSTALL_KEY}"
    RMDir "$INSTDIR"
SectionEnd
