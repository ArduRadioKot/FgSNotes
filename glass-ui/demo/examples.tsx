import { useState } from 'react'
import { flushSync } from 'react-dom'
import * as UI from '../index'

export function GlassButton() {
    const [saved, save] = useState(false)
    return <UI.GlassButton size="lg" onClick={() => save(!saved)}>
        {saved ? 'В избранном' : 'В избранное'}
    </UI.GlassButton>
}

export function GlassActionButton() {
    return <UI.GlassActionButton size="lg" onAction={() => new Promise(resolve => setTimeout(resolve, 900))}
        pendingLabel="Сохранение…" successLabel="Готово" resetAfter={1800}>
        Сохранить
    </UI.GlassActionButton>
}

export function GlassButtonGroup() {
    const [value, set] = useState(100)
    return <UI.GlassButtonGroup aria-label="Масштаб" size="lg">
        <UI.GlassButtonGroupItem aria-label="Уменьшить" disabled={value <= 50} onClick={() => set(value - 10)}>−</UI.GlassButtonGroupItem>
        <UI.GlassButtonGroupItem aria-label="Сбросить" onClick={() => set(100)}>{value}%</UI.GlassButtonGroupItem>
        <UI.GlassButtonGroupItem aria-label="Увеличить" disabled={value >= 200} onClick={() => set(value + 10)}>+</UI.GlassButtonGroupItem>
    </UI.GlassButtonGroup>
}

export function GlassSlideToConfirm() {
    return <UI.GlassSlideToConfirm className="w-full" pendingLabel="Проверка…" successLabel="Подтверждено"
        resetAfter={2000} onConfirm={() => new Promise(resolve => setTimeout(resolve, 700))}>
        Подтвердить
    </UI.GlassSlideToConfirm>
}

export function GlassTabs() {
    const [view, setView] = useState('day')
    return <UI.GlassTabs aria-label="Период" value={view} onValueChange={setView}
        options={[{ value: 'day', label: 'День' }, { value: 'week', label: 'Неделя' }, { value: 'month', label: 'Месяц' }]} />
}

export function Switch() {
    const [on, setOn] = useState(true)
    return <UI.Switch label="Автосохранение" size="lg" checked={on} color="#179eb1" onChange={setOn} />
}

export function RangeSlider() {
    const [level, setLevel] = useState(62)
    return <UI.RangeSlider label="Прозрачность" value={level} color="#179eb1" onChange={setLevel} />
}

export function Checkbox() {
    const [done, setDone] = useState(false)
    return <UI.Checkbox label="Отметить задачу" checked={done} size="lg" color="#179eb1" onChange={setDone} />
}

export function GlassSelect() {
    return <UI.GlassSelect label="Шрифт" defaultValue="mono" options={[
        { value: 'mono', label: 'Моноширинный' },
        { value: 'system', label: 'Системный' },
        { value: 'serif', label: 'С засечками' },
    ]} />
}

export function GlassInput() {
    return <UI.GlassInput aria-label="Заголовок" placeholder="Название заметки" clearLabel="Очистить" size="lg" />
}

export function GlassSearch() {
    return <UI.GlassSearch label="Поиск" placeholder="Поиск заметок" empty="Ничего не найдено"
        layers={[{ value: 'notes', label: 'Заметки', icon: '#', items: [
            { value: 'work', label: 'План работы' },
            { value: 'home', label: 'Список покупок' },
            { value: 'travel', label: 'Путешествие в горы' },
        ] }]} onAction={item => UI.toast(item.label)} />
}

export function GlassDateReel() {
    return <UI.GlassDateReel mode="date" locale="ru-RU" defaultValue="2026-12-18" aria-label="Дата встречи" />
}

export function GlassBadge() {
    return <UI.GlassBadge dotColor="#53e8ae">Онлайн</UI.GlassBadge>
}

export function GlassCard() {
    return <UI.GlassCard className="rounded-[28px] p-6">
        <h3 className="text-xl font-semibold">Дневник поездки</h3>
        <p className="mt-2 text-sm">Утром вышли к озеру. Туман рассеялся, и над водой показались горы.</p>
    </UI.GlassCard>
}

export function GlassAccordion() {
    return <UI.GlassAccordion>
        <UI.GlassAccordionList>
            <UI.GlassAccordionItem value="notes">
                <UI.GlassAccordionTrigger>Заметки</UI.GlassAccordionTrigger>
                <UI.GlassAccordionContent>Черновики сохраняются на устройстве.</UI.GlassAccordionContent>
            </UI.GlassAccordionItem>
            <UI.GlassAccordionItem value="files">
                <UI.GlassAccordionTrigger>Файлы</UI.GlassAccordionTrigger>
                <UI.GlassAccordionContent>Для переноса заметки сохраните её в формате Markdown.</UI.GlassAccordionContent>
            </UI.GlassAccordionItem>
        </UI.GlassAccordionList>
    </UI.GlassAccordion>
}

export function GlassDropdownMenu() {
    return <UI.GlassDropdownMenu>
        <UI.GlassDropdownMenuTrigger>Сортировка</UI.GlassDropdownMenuTrigger>
        <UI.GlassDropdownMenuContent>
            <UI.GlassDropdownMenuItem onSelect={() => UI.toast('По названию')}>По названию</UI.GlassDropdownMenuItem>
            <UI.GlassDropdownMenuItem onSelect={() => UI.toast('По дате')}>По дате</UI.GlassDropdownMenuItem>
        </UI.GlassDropdownMenuContent>
    </UI.GlassDropdownMenu>
}

export function GlassPopover() {
    return <UI.GlassPopover>
        <UI.GlassPopoverTrigger>Сведения</UI.GlassPopoverTrigger>
        <UI.GlassPopoverContent>
            <UI.GlassPopoverTitle>План поездки.md</UI.GlassPopoverTitle>
            <UI.GlassPopoverDescription>235 слов · 2 минуты чтения</UI.GlassPopoverDescription>
            <UI.GlassPopoverClose>Закрыть</UI.GlassPopoverClose>
        </UI.GlassPopoverContent>
    </UI.GlassPopover>
}

export function GlassMenu() {
    const [pinned, pin] = useState(false)
    return <UI.GlassMenu>
        <UI.GlassMenuTrigger>Заметка</UI.GlassMenuTrigger>
        <UI.GlassMenuContent>
            <UI.GlassMenuCheckboxItem value="pinned" checked={pinned} onCheckedChange={pin}>Закрепить</UI.GlassMenuCheckboxItem>
            <UI.GlassMenuSeparator />
            <UI.GlassMenuSub>
                <UI.GlassMenuSubTrigger>Переместить</UI.GlassMenuSubTrigger>
                <UI.GlassMenuSubContent>
                    <UI.GlassMenuItem onSelect={() => UI.toast('В архиве')}>В архив</UI.GlassMenuItem>
                </UI.GlassMenuSubContent>
            </UI.GlassMenuSub>
        </UI.GlassMenuContent>
    </UI.GlassMenu>
}

export function GlassDialog() {
    return <UI.GlassDialog>
        <UI.GlassDialogTrigger>Дублировать</UI.GlassDialogTrigger>
        <UI.GlassDialogContent>
            <UI.GlassDialogTitle>Создать копию?</UI.GlassDialogTitle>
            <UI.GlassDialogDescription>В демонстрации файлы не меняются.</UI.GlassDialogDescription>
            <UI.GlassDialogFooter>
                <UI.GlassDialogClose>Отмена</UI.GlassDialogClose>
                <UI.GlassDialogClose variant="solid" onClick={() => UI.toast.success('Копия создана')}>Создать</UI.GlassDialogClose>
            </UI.GlassDialogFooter>
        </UI.GlassDialogContent>
    </UI.GlassDialog>
}

export function GlassToast() {
    return <UI.GlassButton onClick={() => UI.toast.success('Черновик сохранён', { description: 'План поездки.md' })}>
        Показать уведомление
    </UI.GlassButton>
}

export function Sweep() {
    const [second, setSecond] = useState(false)
    const change = () => flushSync(() => setSecond(!second))
    return <UI.GlassButton onClick={event => {
        if (!UI.sweepPage({ ...UI.sweepFrom(event.currentTarget, 'left'), work: Promise.resolve(), change })) change()
    }} className={second ? 'bg-teal-700 text-white' : 'bg-slate-700 text-white'} material="tinted">
        {second ? 'Назад' : 'Дальше'}
    </UI.GlassButton>
}
