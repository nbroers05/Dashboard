' Starts the dashboard helper without a window (used by the shortcut in the Startup folder).
Set sh = CreateObject("WScript.Shell")
folder = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = folder
sh.Run """" & folder & "\start.bat""", 0, False
