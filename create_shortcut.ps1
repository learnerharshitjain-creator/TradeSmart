$ws = New-Object -ComObject WScript.Shell
$shortcut = $ws.CreateShortcut("C:\Users\TRADERDESK12E\Desktop\TradeSmart Terminal.lnk")
$shortcut.TargetPath = "C:\Users\TRADERDESK12E\Desktop\TradeSmart\run_desktop.bat"
$shortcut.WorkingDirectory = "C:\Users\TRADERDESK12E\Desktop\TradeSmart"
$shortcut.Description = "TradeSmart Virtual F&O Trading Terminal"
$shortcut.IconLocation = "C:\Program Files\Google\Chrome\Application\chrome.exe,0"
$shortcut.Save()
Write-Host "Shortcut created successfully on Desktop: TradeSmart Terminal.lnk"
