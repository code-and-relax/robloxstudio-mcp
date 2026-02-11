# CLAUDE.md — Reglas mandatorias para este proyecto

## Entorno
- **OS:** Windows 11, terminal PowerShell (NO bash)
- **Proyecto:** Roblox Obby de 20 niveles en Roblox Studio, manipulado via MCP tools

## Reglas OBLIGATORIAS

### 1. PowerShell, NO Bash
- Todos los comandos de terminal DEBEN ser compatibles con PowerShell
- NO usar sintaxis bash (&&, ||, heredocs bash, etc.)
- Usar `;` para encadenar comandos, `$()` para sustitución
- Comillas: usar comillas dobles por defecto en PowerShell

### 2. Node.js para cálculos y operaciones batch
- Todos los cálculos de gaps, posiciones, y lógica de fix DEBEN ejecutarse como scripts Node.js
- Usar `node -e "..."` o escribir archivos .js temporales y ejecutar con `node script.js`
- NUNCA usar .ps1 scripts para lógica compleja
- NUNCA hacer cálculos manuales en el chat — siempre usar código

### 3. MCP tools — Formato correcto
- `set_property` con Vector3: usar objeto `{"X": n, "Y": n, "Z": n}` — NO strings
- `mass_get_property` NO soporta Vector3 — usar `get_instance_properties` individual
- `mass_set_property` NO soporta Vector3 — usar `set_property` individual
- Máximo ~10 llamadas MCP en paralelo por batch

### 4. Eficiencia
- NO hacer una llamada MCP por plataforma cuando se puede calcular todo en un script Node.js primero
- Calcular TODOS los cambios necesarios en un solo script, luego aplicar en batch
- Minimizar round-trips: agrupar operaciones

### 5. Errores conocidos y soluciones
- **Error "unexpected EOF while looking for matching"**: Ocurre al usar comillas simples en node -e dentro de PowerShell. SOLUCIÓN: Escribir el script a un archivo .js temporal y ejecutar con `node archivo.js`
- **Vector3 como string**: set_property NO acepta "0, 5, -80". DEBE ser {"X":0, "Y":5, "Z":-80}
- **mass_get_property con Vector3**: Retorna null/error. Usar get_instance_properties individual
- **Bash syntax en PowerShell**: && no funciona, heredocs no funcionan. Usar ; o comandos separados

### 6. Datos del Obby
- 20 niveles (Level_01 a Level_20) + Lobby
- ~135 plataformas total
- Ruta base: game.Workspace.Obby
- KillBricks NO son landable — excluir de cálculos de gaps
- Progresión en eje Z negativo, Y incrementa con altura

### 7. Validación de scripts Roblox (OBLIGATORIO)
- Después de CADA edición de script via MCP (`set_script_source`, `edit_script_lines`, `insert_script_lines`, `delete_script_lines`), SIEMPRE ejecutar validación de sintaxis:
```lua
-- Ejecutar via execute_lua:
local src = game.Path.To.Script.Source
local fn, err = loadstring(src)
return err or "OK"
```
- Si retorna error, corregir INMEDIATAMENTE antes de continuar
- NO asumir que la edición fue exitosa solo porque el MCP tool retornó success — eso solo confirma que las líneas se escribieron, NO que el Lua es válido
- Para scripts grandes (>100 líneas editadas), verificar también que las líneas alrededor del punto de edición no quedaron duplicadas o rotas
