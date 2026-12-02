@echo off
if not exist "%~dp0node_modules\electron\dist\electron.exe" goto nosetup
if not exist "%~dp0dist\index.html" goto nobuild
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
exit /b
:nosetup
rem 한글 안내를 보이려고 여기서만 UTF-8로 바꾼다.
chcp 65001 >nul
echo.
echo  이 폴더는 담벼락의 소스 코드라서 바로 실행되지 않습니다.
echo  실행용은 깃허브 Releases에서 dambyeorak-windows-x64 zip을 받아
echo  압축을 풀고 담벼락.exe를 실행하세요.
echo    https://github.com/lance06034-glitch/dambyeorak-public/releases/latest
echo.
echo  개발용으로 쓰려면 Node.js를 설치한 뒤 이 폴더에서 npm install, npm run build를 하세요.
echo.
pause
exit /b
:nobuild
chcp 65001 >nul
echo.
echo  화면 파일(dist)이 없습니다. 이 폴더에서 npm run build를 한 번 하세요.
echo.
pause
