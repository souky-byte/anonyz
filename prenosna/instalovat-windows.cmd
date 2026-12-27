@echo off
rem Zkopiruje Anonyz do slozky uzivatele a prida zastupce do nabidky Start. Prava spravce nepotrebuje.
setlocal
cd /d "%~dp0"
set "CIL=%LOCALAPPDATA%\Anonyz"
if not exist "%CIL%" mkdir "%CIL%"
copy /y anonyz.html "%CIL%\" >nul || goto chyba
copy /y LICENSE "%CIL%\" >nul
copy /y NOTICE "%CIL%\" >nul
copy /y THIRD_PARTY_LICENSES.txt "%CIL%\" >nul
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath(Programs)+\Anonyz.lnk); $s.TargetPath=$env:CIL+\anonyz.html; $s.Save()" || goto chyba
echo Hotovo. Anonyz najdete v nabidce Start.
pause
exit /b 0
:chyba
echo Instalace se nepovedla. Soubor anonyz.html muzete otevrit i primo odsud.
pause
exit /b 1
