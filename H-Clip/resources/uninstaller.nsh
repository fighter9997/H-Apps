; H! Clip keeps its downloaded models (several GB) in the user's AppData. A plain
; uninstall left them behind with nothing telling the user. Ask, defaulting to
; keep them (a reinstall then needs no new download). Updates never ask: they
; run the uninstaller too, with --updated. A silent uninstall (/S) keeps them.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    ${if} ${FileExists} "$APPDATA\H! Clip\models\*.*"
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "تريد تمسح كمان نماذج الكلام اللي نزلت (عدة گيگات)؟$\r$\nإذا ما مسحتها، ترجع تشتغل بدون تحميل من جديد إذا نصبت H! Clip مرة ثانية.$\r$\n$\r$\nAlso delete the downloaded speech models (several GB)?$\r$\nIf you keep them, a new install of H! Clip uses them without downloading again." /SD IDNO IDNO hclip_keep_models
      RMDir /r "$APPDATA\H! Clip\models"
      hclip_keep_models:
    ${endif}
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
  ${endif}
!macroend
