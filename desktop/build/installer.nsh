!macro customInstall
  ClearErrors
  ${GetParameters} $R0
  ${GetOptions} $R0 "/RELAUNCH" $R1
  ${IfNot} ${Errors}
    ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--updated"
  ${EndIf}
!macroend

!macro customUnInstall
  ${if} ${isUpdated}
    ${if} ${FileExists} "$INSTDIR\resources\runtime\node.exe"
    ${andIf} ${FileExists} "$INSTDIR\resources\core\bin\fuckpilot.mjs"
      nsExec::ExecToLog '"$INSTDIR\resources\runtime\node.exe" "$INSTDIR\resources\core\bin\fuckpilot.mjs" stop'
      Sleep 300
    ${endif}
  ${endif}

  ${ifNot} ${isUpdated}
    StrCpy $R2 "0"
    ClearErrors
    ${GetParameters} $R0
    ${GetOptions} $R0 "/PURGE" $R1
    ${ifNot} ${Errors}
      StrCpy $R2 "1"
    ${endif}

    ${ifNot} ${Silent}
    ${andIf} $R2 != "1"
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "是否同时删除用户配置、DeepSeek API Key 和历史记录 (~/.fuckpilot)？$\r$\n$\r$\n点击「是」彻底清除所有数据；点击「否」仅卸载应用并保留配置。" IDNO fpSkipPurgePrompt
        StrCpy $R2 "1"
      fpSkipPurgePrompt:
    ${endif}

    StrCpy $R4 ""
    ${if} ${FileExists} "$INSTDIR\resources\runtime\node.exe"
      StrCpy $R4 "$INSTDIR\resources\runtime\node.exe"
    ${else}
      ReadEnvStr $R3 "USERPROFILE"
      ${if} $R3 != ""
      ${andIf} ${FileExists} "$R3\.fuckpilot\runtime\node.exe"
        StrCpy $R4 "$R3\.fuckpilot\runtime\node.exe"
      ${endif}
    ${endif}

    ${if} $R4 != ""
    ${andIf} ${FileExists} "$INSTDIR\resources\core\bin\fuckpilot.mjs"
      ${if} $R2 == "1"
        nsExec::ExecToLog '"$R4" "$INSTDIR\resources\core\bin\fuckpilot.mjs" uninstall --desktop --purge'
      ${else}
        nsExec::ExecToLog '"$R4" "$INSTDIR\resources\core\bin\fuckpilot.mjs" uninstall --desktop'
      ${endif}
      Sleep 300
    ${endif}

    ReadEnvStr $R5 "FUCKPILOT_AUTOSTART_REG_VALUE"
    ${if} $R5 == ""
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "FuckPilot"
    ${endif}
  ${endif}
!macroend
