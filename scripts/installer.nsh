; 卸载（或覆盖安装）时程序可能被强行结束，来不及还原系统桌面图标：这里补上。用户自己在 Windows 里关掉图标的不动。
!macro dfgRestoreIcons
  ReadRegDWORD $3 HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced" "HideIcons"
  ${If} $3 != 1
    FindWindow $0 "Progman"
    FindWindow $1 "SHELLDLL_DefView" "" $0
    StrCpy $0 0
    ${Do}
      ${If} $1 <> 0
        ${ExitDo}
      ${EndIf}
      FindWindow $0 "WorkerW" "" 0 $0
      ${If} $0 = 0
        ${ExitDo}
      ${EndIf}
      FindWindow $1 "SHELLDLL_DefView" "" $0
    ${Loop}
    ${If} $1 <> 0
      FindWindow $2 "SysListView32" "" $1
      ${If} $2 <> 0
        ShowWindow $2 5
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
!macro customUnInstall
  !insertmacro dfgRestoreIcons
  ${ifNot} ${isUpdated}
    ; 开机启动项：程序用 setLoginItemSettings 写的，值名是 AppUserModelID（即 appId）。升级时留着，免得用户开着的开机启动丢了
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    ; 程序缓存，不是用户数据：在线更新下载的安装包、Chromium 自己的缓存（GPU、Code Cache 等）。升级时不删：正在运行的安装程序就在前一个里面
    RMDir /r "$LOCALAPPDATA\deskforgeon-updater"
    RMDir /r "$APPDATA\${PRODUCT_NAME}"
    ; 用户数据（便签、设置、日子……）缺省保留；用户在对话框里选「是」，或静默卸载时明确带 /DELETEDATA，才删。升级时从不问、从不删
    StrCpy $R8 "$LOCALAPPDATA\${PRODUCT_NAME} Data"
    ${If} ${FileExists} "$R8\*.*"
      StrCpy $R9 0
      ${GetParameters} $R7
      ClearErrors
      ${GetOptions} $R7 "/DELETEDATA" $R6
      ${IfNot} ${Errors}
        StrCpy $R9 1
      ${ElseIfNot} ${Silent}
        ${If} $LANGUAGE == 2052
          MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "要同时删除你的数据吗？$\r$\n$\r$\n包括便签、卡片布局、城市、汇率和其他设置，在这个文件夹里：$\r$\n$R8$\r$\n$\r$\n选「否」会保留，以后重装还在。" IDNO dfgKeep
        ${Else}
          MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your data?$\r$\n$\r$\nThis includes notes, card layout, cities, exchange rates and other settings, in this folder:$\r$\n$R8$\r$\n$\r$\nChoose No to keep it; it will still be there if you reinstall." IDNO dfgKeep
        ${EndIf}
        StrCpy $R9 1
        dfgKeep:
      ${EndIf}
      ${If} $R9 == 1
        RMDir /r "$R8"
        ${If} ${FileExists} "$R8\*.*"
        ${AndIfNot} ${Silent}
          ${If} $LANGUAGE == 2052
            MessageBox MB_OK|MB_ICONEXCLAMATION "有些数据没能删掉（可能正被别的程序占用），还在这里：$\r$\n$R8"
          ${Else}
            MessageBox MB_OK|MB_ICONEXCLAMATION "Some data could not be deleted (it may be in use) and is still here:$\r$\n$R8"
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${endIf}
!macroend
