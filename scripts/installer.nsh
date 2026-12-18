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
!macroend
