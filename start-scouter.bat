@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"

title Scouter - Inicializador

set "SETUP_MARKER=%~dp0.scouter-setup-done"
set "NEEDS_SETUP=0"

if not exist "%SETUP_MARKER%" set "NEEDS_SETUP=1"
if not exist "%~dp0node_modules" set "NEEDS_SETUP=1"
if not exist "%~dp0apps\worker\.venv" set "NEEDS_SETUP=1"

if "%NEEDS_SETUP%"=="1" (
    echo ============================================================
    echo  Scouter - Primeira inicializacao detectada
    echo  Instalando dependencias do Frontend/API e Backend Worker...
    echo ============================================================
    echo.

    where node >nul 2>&1
    if errorlevel 1 (
        echo [ERRO] Node.js nao encontrado. Instale o Node.js 22+ e tente novamente.
        pause
        exit /b 1
    )

    where npm >nul 2>&1
    if errorlevel 1 (
        echo [ERRO] npm nao encontrado. Instale o Node.js 22+ e tente novamente.
        pause
        exit /b 1
    )

    where uv >nul 2>&1
    if errorlevel 1 (
        echo [ERRO] uv nao encontrado. Instale via: powershell -c "irm https://astral.sh/uv/install.ps1 | iex"
        pause
        exit /b 1
    )

    echo [1/3] Instalando dependencias Node.js ^(apps/web^)...
    call npm install
    if errorlevel 1 (
        echo [ERRO] Falha ao executar npm install.
        pause
        exit /b 1
    )

    echo [2/3] Gerando Prisma Client...
    call npm run db:generate
    if errorlevel 1 (
        echo [ERRO] Falha ao gerar Prisma Client.
        pause
        exit /b 1
    )

    echo [3/3] Instalando dependencias Python 3.12 ^(apps/worker^)...
    pushd "%~dp0apps\worker"
    call uv sync --python 3.12 --extra dev
    if errorlevel 1 (
        popd
        echo [ERRO] Falha ao executar uv sync no worker.
        pause
        exit /b 1
    )
    popd

    if not exist "%~dp0.env" (
        if exist "%~dp0.env.example" (
            copy /Y "%~dp0.env.example" "%~dp0.env" >nul
            echo [INFO] Arquivo .env criado a partir de .env.example. Preencha suas credenciais quando necessario.
        )
    )

    echo setup_completed=%DATE% %TIME%> "%SETUP_MARKER%"
    echo.
    echo [OK] Dependencias instaladas com sucesso!
    echo.
) else (
    echo [OK] Dependencias ja instaladas. Iniciando diretamente...
    echo.
)

echo Verificando banco PostgreSQL local...
if exist "%~dp0.pgdata\PG_VERSION" (
    if exist "C:\Program Files\PostgreSQL\18\bin\pg_isready.exe" (
        "C:\Program Files\PostgreSQL\18\bin\pg_isready.exe" -h localhost -p 5433 >nul 2>&1
        if errorlevel 1 (
            echo Iniciando PostgreSQL local ^(porta 5433^)...
            start "Scouter - PostgreSQL (5433)" /min cmd /c ""C:\Program Files\PostgreSQL\18\bin\postgres.exe" -D "%~dp0.pgdata" -p 5433"
            timeout /t 2 /nobreak >nul
        )
    )
) else (
    where docker >nul 2>&1
    if not errorlevel 1 (
        docker ps -a --format "{{.Names}}" 2>nul | findstr /x "scouter-db" >nul 2>&1
        if not errorlevel 1 (
            docker start scouter-db >nul 2>&1
        )
    )
)

echo Iniciando Frontend + API ^(Next.js em http://localhost:3000^)...
if exist "%~dp0.env" (
    copy /Y "%~dp0.env" "%~dp0apps\web\.env" >nul
)
start "Scouter - Web (Frontend + API)" cmd /k "cd /d ""%~dp0"" && npm run dev:web"

echo Iniciando Backend Worker ^(Python Scraper em apps/worker^)...
start "Scouter - Worker (Backend)" cmd /k "cd /d ""%~dp0apps\worker"" && set LOG_LEVEL=INFO && if defined DATABASE_URL (uv run python -m jobpilot_worker.scraper) else (echo [INFO] DATABASE_URL nao definido - executando worker em modo --dry-run && uv run python -m jobpilot_worker.scraper --dry-run)"

timeout /t 4 /nobreak >nul
start "" "http://localhost:3000"

echo.
echo Scouter iniciado!
echo  - Web / API: http://localhost:3000
echo  - Worker:    executando na janela "Scouter - Worker (Backend)"
echo.
endlocal
exit /b 0
