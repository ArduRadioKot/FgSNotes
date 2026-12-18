# Glass UI для FgSNotes

[Автономный каталог](dist/index.html) содержит 21 пример с кодом на TSX. Откройте собранный HTML-файл в браузере. В нём можно менять фон и тему, пробовать элементы управления и копировать код. Для просмотра достаточно одного файла.

## Сборка и проверка

Для сборки каталога из корня FgSNotes нужны следующие команды.

```sh
npm install --prefix glass-ui
npm --prefix glass-ui run check
npm --prefix glass-ui run build
```

Сборка формирует `glass-ui/dist/index.html` из [живых примеров](demo/examples.tsx). Тест каталога использует Playwright из корневого проекта и установленный Chromium. Он открывает файл без сети и проверяет все примеры, а на узком экране отключает WebGL2 и проверяет отрисовку и управление с клавиатуры.

```sh
node --test glass-ui/demo/catalog.test.mjs
```

Для Electron команда `npm run glass:build` из корня FgSNotes собирает [адаптер для элементов управления](controls.ts) в `src/liquid-glass/controls.js`. После правок адаптера или его зависимостей пересоберите этот файл и запустите `npm run test:ui`.

## Использование в React

В проекте с React и React DOM 19.2, Tailwind CSS 4 и поддержкой TSX установите локальный пакет. Здесь папка `glass-ui` лежит в корне проекта.

```sh
npm install --install-links ./glass-ui
```

Для сканирования компонентов укажите в Tailwind путь относительно файла CSS. В примере стили лежат в `src/app.css`, а тёмную тему включает класс `dark` на `<html>`.

```css
@import "tailwindcss";
@source "../node_modules/@fgsnotes/glass-ui/components";
@custom-variant dark (&:where(.dark, .dark *));
```

Компоненты экспортируются из [index.ts](index.ts). Для приложения с серверным рендерингом используйте клиентский компонент.

```tsx
'use client'

import { useState } from 'react'
import { Switch } from '@fgsnotes/glass-ui'

export function NoteOptions() {
    const [wrap, setWrap] = useState(true)
    return <Switch label="Перенос слов" checked={wrap} onChange={setWrap} />
}
```

Внутри каталога тот же набор подключён напрямую через `import * as UI from '../index'`. Для уведомлений установите `<UI.GlassToaster />` один раз в корне приложения.

## Происхождение

Компоненты основаны на [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) Билала Абдуллаха Гюршена (Bilal Abdullah Gürşen). Условия распространения указаны в [лицензии MIT](components/LICENSE). Сохраните уведомление об авторских правах и текст лицензии при распространении набора.

Исходный [файл реестра](https://liquidglass.onemorethink.dev/r/liquid-glass.json) до локальных изменений имел SHA-256 `268fa40daaace833f4a578231bed4da25943a378363a9b1ae89e5437371308ec`. В FgSNotes добавлены общая точка входа, русскоязычный каталог, адаптер для редактора и отрисовка переключателя, флажка и ползунка через Canvas 2D при недоступном WebGL2.
