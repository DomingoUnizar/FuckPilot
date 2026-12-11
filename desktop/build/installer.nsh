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
      ${if} $LANGUAGE == 2052
      ${orIf} $LANGUAGE == 1028
      ${orIf} $LANGUAGE == 3076
      ${orIf} $LANGUAGE == 4100
      ${orIf} $LANGUAGE == 5124
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "是否同时删除用户配置、所有服务的 API 密钥和历史记录 (~/.fuckpilot)？$\r$\n$\r$\n点击「是」彻底清除所有数据；点击「否」仅卸载应用并保留配置。" IDNO fpSkipPurgePrompt
          StrCpy $R2 "1"
      ${elseIf} $LANGUAGE == 1034
      ${orIf} $LANGUAGE == 3082
      ${orIf} $LANGUAGE == 2058
      ${orIf} $LANGUAGE == 4106
      ${orIf} $LANGUAGE == 5130
      ${orIf} $LANGUAGE == 6154
      ${orIf} $LANGUAGE == 7178
      ${orIf} $LANGUAGE == 8202
      ${orIf} $LANGUAGE == 9226
      ${orIf} $LANGUAGE == 10250
      ${orIf} $LANGUAGE == 11274
      ${orIf} $LANGUAGE == 12298
      ${orIf} $LANGUAGE == 13322
      ${orIf} $LANGUAGE == 14346
      ${orIf} $LANGUAGE == 15370
      ${orIf} $LANGUAGE == 16394
      ${orIf} $LANGUAGE == 17418
      ${orIf} $LANGUAGE == 18442
      ${orIf} $LANGUAGE == 19466
      ${orIf} $LANGUAGE == 20490
      ${orIf} $LANGUAGE == 21514
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "¿Eliminar también la configuración, las claves de API de todos los proveedores y el historial (~/.fuckpilot)?$\r$\n$\r$\nHaz clic en «Sí» para borrar todos los datos; haz clic en «No» para desinstalar solo la aplicación y conservar la configuración." IDNO fpSkipPurgePrompt
          StrCpy $R2 "1"
      ${else}
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Delete user config, all provider API keys, and history (~/.fuckpilot) as well?$\r$\n$\r$\nClick $\"Yes$\" to delete all data permanently; click $\"No$\" to uninstall the app only and keep your config." IDNO fpSkipPurgePrompt
          StrCpy $R2 "1"
      ${endif}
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
