' ClubMode Connector: start it with no console window. "--show" opens its page.
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
args = ""
If WScript.Arguments.Count > 0 Then args = " " & WScript.Arguments(0)
sh.CurrentDirectory = dir
sh.Run """" & dir & "\node.exe"" """ & dir & "\connector.js""" & args, 0, False
