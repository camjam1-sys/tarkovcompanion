; Fresh installs ask whether to add a desktop shortcut. Updates (which run quietly) don't ask and leave any
; existing shortcut alone; uninstalling removes it.
!macro customInstall
  ${ifNot} ${isUpdated}
    IfSilent skipShortcut
    MessageBox MB_YESNO|MB_ICONQUESTION "Add a Tarkov Buddi App shortcut to your desktop?" IDNO skipShortcut
    CreateShortCut "$DESKTOP\Tarkov Buddi App.lnk" "$appExe" "" "$appExe" 0
    skipShortcut:
  ${endIf}
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    Delete "$DESKTOP\Tarkov Buddi App.lnk"
  ${endIf}
!macroend
