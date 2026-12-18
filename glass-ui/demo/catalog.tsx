import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as examples from './examples'
import { GlassToaster } from '../index'

type Name = keyof typeof examples
declare const snippets: Record<Name, string>
const groups: [string, [Name, string][]][] = [
    ['Действия', [
        ['GlassButton', 'Нажмите на кнопку, чтобы поменять подпись. Удерживайте и потяните в сторону, чтобы увидеть преломление.'],
        ['GlassActionButton', 'Кнопка показывает ход действия и его результат. Попробуйте сохранить пример.'],
        ['GlassButtonGroup', 'Измените масштаб кнопками по краям. Нажмите на число, чтобы вернуть 100%.'],
        ['GlassSlideToConfirm', 'Доведите бегунок до конца или отпустите раньше, чтобы отменить действие.'],
    ]],
    ['Выбор и ввод', [
        ['GlassTabs', 'Переключите период. Линза перемещается вместе с выбранным пунктом.'],
        ['Switch', 'Перетяните переключатель или нажмите на подпись.'],
        ['RangeSlider', 'Потяните за бегунок. Для точной настройки используйте стрелки на клавиатуре.'],
        ['Checkbox', 'Нажмите на отметку или на текст задачи.'],
        ['GlassSelect', 'Выберите шрифт из раскрывающегося списка.'],
        ['GlassInput', 'Введите заголовок. Справа появится кнопка очистки.'],
        ['GlassSearch', 'Введите «план» или «горы» и выберите заметку из результатов.'],
        ['GlassDateReel', 'Прокрутите столбцы, чтобы выбрать дату встречи.'],
    ]],
    ['Содержимое', [
        ['GlassCard', 'Смените фон в правом верхнем углу примера и сравните, как меняется преломление по краям карточки.'],
        ['GlassBadge', 'Короткая подпись показывает состояние подключения.'],
        ['GlassAccordion', 'Разверните один из разделов, чтобы прочитать пояснение.'],
    ]],
    ['Меню и окна', [
        ['GlassDropdownMenu', 'Выберите порядок сортировки. Результат появится в уведомлении.'],
        ['GlassPopover', 'Откройте краткие сведения о заметке. Нажмите за пределами окна, чтобы его закрыть.'],
        ['GlassMenu', 'Закрепите заметку или откройте подменю перемещения.'],
        ['GlassDialog', 'Откройте диалог и подтвердите действие или отмените его клавишей Esc.'],
        ['GlassToast', 'Нажмите несколько раз, чтобы собрать уведомления в стопку.'],
        ['Sweep', 'Нажмите на кнопку, чтобы запустить волну перехода между состояниями.'],
    ]],
]
const items = groups.flatMap(([, rows]) => rows)
const readHash = () => items.find(([name]) => name === location.hash.slice(1)) || items[0]
const palettes = ['Лагуна', 'Закат', 'Лёд']
const glyphs = {
    sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42m-11.3 11.3-1.42 1.42M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
    moon: 'M20.8 13.1A9 9 0 1 1 10.9 3.2a7 7 0 0 0 9.9 9.9Z',
    reset: 'M3 5v5h5M3 10a9 9 0 1 1 2.4 8.3',
    copy: 'M8 9q0-2 2-2h9q2 0 2 2v10q0 2-2 2h-9q-2 0-2-2ZM15 4V3H4v12h1',
    search: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5 5',
}
function Glyph({ name }: {name: keyof typeof glyphs}) {
    return <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={glyphs[name]}/></svg>
}

function Code({ name }: {name: Name}) {
    const [label, setLabel] = useState('Копировать')
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(snippets[name])
            setLabel('Скопировано')
        } catch {
            const range = document.createRange()
            range.selectNodeContents(document.querySelector('pre code')!)
            getSelection()?.removeAllRanges()
            getSelection()?.addRange(range)
            setLabel('Текст выделен')
        }
        setTimeout(() => setLabel('Копировать'), 1800)
    }
    const parts = snippets[name].split(/('[^'\n]*'|"[^"\n]*"|\b(?:return|function|const|export|import|from)\b|\bUI\.\w+)/g)
    return <section className="source">
        <header><span>Пример <small>TSX</small></span><button onClick={copy}><Glyph name="copy"/>{label}</button></header>
        <pre tabIndex={0}><code>{parts.map((part, i) => i % 2 === 0 ? part :
            <span key={i} className={part.startsWith('UI.') ? 'symbol' : /^['"]/.test(part) ? 'literal' : 'keyword'}>{part}</span>)}</code></pre>
    </section>
}

function Catalog() {
    const [[name, hint], choose] = useState(readHash)
    const [query, search] = useState('')
    const [light, setLight] = useState(false)
    const [bg, setBg] = useState(0)
    const [version, reset] = useState(0)
    useEffect(() => {
        const change = () => { choose(readHash()); document.querySelector('main')?.scrollTo(0, 0) }
        window.addEventListener('hashchange', change)
        return () => window.removeEventListener('hashchange', change)
    }, [])
    useEffect(() => {
        document.documentElement.classList.toggle('dark', !light)
        document.documentElement.dataset.theme = light ? 'light' : 'dark'
    }, [light])
    const Example = examples[name]
    const filter = ([key]: [Name, string]) => key.toLowerCase().includes(query.trim().toLowerCase())
    return <>
        <aside>
            <div className="brand">
                <svg aria-hidden width="33" height="33" viewBox="0 0 34 34" fill="none">
                    {[0, 5, 10].map((x,i) => <rect key={x} x={2+x} y={12-x} width="20" height="20" rx="7" stroke="currentColor" fill="currentColor" fillOpacity={.12+.12*i}/>)}
                </svg>Glass UI
            </div>
            <label className="filter"><Glyph name="search"/><input type="search" aria-label="Найти компонент" placeholder="Найти компонент" value={query} onChange={e => search(e.target.value)}/></label>
            <nav aria-label="Компоненты">
                {groups.map(([group, rows]) => rows.some(filter) && <section key={group}>
                    <h2>{group}</h2>
                    {rows.filter(filter).map(([key]) => <a key={key} href={'#'+key} aria-current={key === name ? 'page' : undefined}>{key}</a>)}
                </section>)}
                {!items.some(filter) && <p>Ничего не найдено</p>}
            </nav>
            <select aria-label="Компонент" value={name} onChange={e => location.hash = e.target.value}>
                {groups.map(([group, rows]) => <optgroup key={group} label={group}>{rows.map(([key]) => <option key={key}>{key}</option>)}</optgroup>)}
            </select>
        </aside>
        <main>
            <div className="page">
                <header className="heading">
                    <h1>{name}</h1>
                    <button className="theme" onClick={() => setLight(!light)} aria-label={light ? 'Тёмная тема' : 'Светлая тема'}>
                        <Glyph name={light ? 'moon' : 'sun'}/>
                    </button>
                </header>
                <p className="hint">{hint}</p>
                <div className="stage">
                    <img alt="" className="backdrop" src={scenes[Number(light)*3 + bg]} />
                    <div className="scene-tools">
                        <div className="palette" role="group" aria-label="Фон">
                            {palettes.map((label, i) => <button key={i} aria-label={label} title={label} aria-pressed={bg === i} onClick={() => setBg(i)}/>)}
                        </div>
                        <button className="reset" key="reset" title="Сбросить пример" aria-label="Сбросить пример" onClick={() => reset(version+1)}><Glyph name="reset"/></button>
                    </div>
                    <div className="example" data-demo={name} key={name+version+bg+light}><Example/></div>
                </div>
                <Code key={name} name={name}/>
                <footer>FgSNotes <span>·</span> <a href="https://github.com/bilalgursen/liquid-glass">Liquid Glass UI</a> <span>·</span> MIT</footer>
            </div>
        </main>
        <GlassToaster title="Уведомления" labels={{ less: 'Свернуть', clear: 'Очистить' }}/>
    </>
}
declare const scenes: string[]
createRoot(document.getElementById('catalog')!).render(<Catalog/>)
