import React, { useState, useMemo, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import { canEditProjects, hasRole } from '../utils/roles';
import { FILE_KINDS, LINE_CATEGORIES, LINE_CATEGORY_CHOICES, lineCategoryOf, lineFieldsFor, exportProjectsCsv, exportProjectsXlsx, readImportFile, ImportFileError } from '../utils/projectFile';
import { AnimatePresence, motion } from 'framer-motion'; // eslint-disable-line no-unused-vars
import {
    Search, Calendar, FileCheck,
    Check, Plus, X, ArrowUpDown, ArrowUp, ArrowDown, Edit, Info, ChevronDown, Trash2,
    MapPin, Hash, Cpu, CalendarDays, ShieldCheck, Settings2,
    Copy, Download, Upload, Minus, ChevronLeft, ChevronRight, PhoneOff, MapPinOff,
    FileSpreadsheet, FileText, ArrowRight
} from 'lucide-react';

/* ─── 回線区分のバッジ ─────────────────────────────────────────────────── */
const LINE_CATEGORY_COLORS = {
    'フルタイム光': '56,189,248',
    '光単独': '129,140,248',
    'ソフトバンク': '232,121,249',
    'アナログ': '148,163,184',
    '未登録': '100,116,139',
};

const LineCategoryBadge = ({ category }) => {
    const rgb = LINE_CATEGORY_COLORS[category];
    return (
        <span style={{
            display: 'inline-flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
            height: '28px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '8px', lineHeight: 1,
            fontSize: '11px', fontWeight: 700, whiteSpace: 'nowrap',
            color: `rgb(${rgb})`, background: `rgba(${rgb},0.1)`, border: `1px solid rgba(${rgb},0.3)`,
        }}>{category}</span>
    );
};

/* ─── ステータスカラー定義（システム共通） ──────────────────────────────── */
const STATUS_OPTIONS = ['未対応', '対応予定', '対応済', 'リスケ'];
const STATUS_COLORS = {
    '対応済': { bg: 'rgba(16,185,129,0.13)', border: 'rgba(16,185,129,0.4)', text: '#10b981', dot: 'rgba(16,185,129,0.9)' },
    '対応予定': { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.38)', text: '#f59e0b', dot: 'rgba(245,158,11,0.9)' },
    '未対応': { bg: 'rgba(100,116,139,0.1)', border: 'rgba(100,116,139,0.3)', text: '#94a3b8', dot: 'rgba(100,116,139,0.8)' },
    'リスケ': { bg: 'rgba(239,68,68,0.1)', border: 'rgba(239,68,68,0.32)', text: '#f87171', dot: 'rgba(239,68,68,0.9)' },
};

/* ─── 日本の祝日判定 ──────────────────────────────────────────────────────── */
const getJpHolidays = (year) => {
    const h = new Set();
    const add = (m, d) => h.add(`${year}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`);
    // 春分・秋分 (近似計算)
    const shunbun = Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
    const shubun  = Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
    // 固定祝日
    add(1,1); add(2,11); add(2,23); add(4,29); add(5,3); add(5,4); add(5,5);
    add(8,11); add(11,3); add(11,23); add(3,shunbun); add(9,shubun);
    // ハッピーマンデー
    const nthMon = (m, n) => { const d = new Date(year,m-1,1); const diff=(1-d.getDay()+7)%7; return new Date(year,m-1,1+diff+(n-1)*7).getDate(); };
    add(1, nthMon(1,2)); // 成人の日
    add(7, nthMon(7,3)); // 海の日
    add(9, nthMon(9,3)); // 敬老の日
    add(10,nthMon(10,2));// 体育の日
    // 振替休日：日曜祝日の翌月曜
    const dates = [...h].map(s => new Date(s));
    dates.forEach(d => {
        if (d.getDay() === 0) {
            const next = new Date(d); next.setDate(next.getDate()+1);
            h.add(`${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-${String(next.getDate()).padStart(2,'0')}`);
        }
    });
    return h;
};

/* ─── MiniCalendar ────────────────────────────────────────────────────────── */
const WEEK_DAYS = ['日', '月', '火', '水', '木', '金', '土'];

const MiniCalendar = ({ value, onChange, onClear }) => {
    const today = new Date();
    const initDate = value ? new Date(value.replace(/\//g, '-')) : today;
    const [viewYear, setViewYear] = useState(initDate.getFullYear());
    const [viewMonth, setViewMonth] = useState(initDate.getMonth());

    const selectedStr = value ? value.replace(/\//g, '-') : '';

    const prevMonth = (e) => { e.stopPropagation(); setViewMonth(m => { if (m === 0) { setViewYear(y => y - 1); return 11; } return m - 1; }); };
    const nextMonth = (e) => { e.stopPropagation(); setViewMonth(m => { if (m === 11) { setViewYear(y => y + 1); return 0; } return m + 1; }); };

    // Build calendar grid
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);

    const toStr = (d) => `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const holidays = useMemo(() => getJpHolidays(viewYear), [viewYear]);

    return (
        <div style={{ width: 252 }} onMouseDown={e => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between mb-3 px-1">
                <button type="button" onPointerDown={prevMonth}
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors text-white/50 hover:text-white">
                    <ChevronLeft size={14} />
                </button>
                <span className="text-[12px] font-bold text-white/90 tracking-wide select-none">
                    {viewYear}年 {viewMonth + 1}月
                </span>
                <button type="button" onPointerDown={nextMonth}
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors text-white/50 hover:text-white">
                    <ChevronRight size={14} />
                </button>
            </div>

            {/* Week labels */}
            <div className="grid grid-cols-7 mb-1">
                {WEEK_DAYS.map((w, i) => (
                    <div key={w} className="text-center text-[12px] font-semibold py-1 select-none"
                        style={{ color: i === 0 ? '#f87171' : i === 6 ? '#60a5fa' : 'rgba(255,255,255,0.3)' }}>
                        {w}
                    </div>
                ))}
            </div>

            {/* Days */}
            <div className="grid grid-cols-7 gap-y-0.5">
                {cells.map((d, idx) => {
                    if (!d) return <div key={`e-${idx}`} />;
                    const ds = toStr(d);
                    const isSelected = ds === selectedStr;
                    const isToday = ds === todayStr;
                    const isSun = (idx % 7) === 0;
                    const isSat = (idx % 7) === 6;
                    const isHoliday = holidays.has(ds);
                    const isRed = isSun || isHoliday;
                    return (
                        <button
                            key={ds}
                            type="button"
                            onPointerDown={(e) => { e.stopPropagation(); const clicked = new Date(ds); const todayDate = new Date(); todayDate.setHours(0,0,0,0); if (clicked < todayDate) { if (!window.confirm(`${ds} は過去の日付です。設定してよろしいですか？`)) return; } onChange(ds); }}
                            className="h-8 w-full flex items-center justify-center rounded-lg text-[13px] font-medium transition-all select-none"
                            style={{
                                background: isSelected ? 'rgba(139,92,246,0.85)' : isToday ? 'rgba(139,92,246,0.18)' : 'transparent',
                                color: isSelected ? '#fff' : isToday ? '#a78bfa' : isRed ? '#f87171' : isSat ? '#60a5fa' : 'rgba(255,255,255,0.75)',
                                fontWeight: isSelected || isToday ? 700 : 400,
                                boxShadow: isSelected ? '0 0 10px rgba(139,92,246,0.5)' : 'none',
                            }}
                            onMouseOver={e => { if (!isSelected) e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; }}
                            onMouseOut={e => { if (!isSelected) e.currentTarget.style.background = isToday ? 'rgba(139,92,246,0.18)' : 'transparent'; }}
                        >
                            {d}
                        </button>
                    );
                })}
            </div>

            {/* Clear button */}
            <div className="mt-3 pt-2.5" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
                <button
                    type="button"
                    onPointerDown={(e) => { e.stopPropagation(); onClear(); }}
                    className="w-full py-1.5 rounded-lg text-[13px] font-medium transition-all"
                    style={{ color: selectedStr ? 'rgba(248,113,113,0.75)' : 'rgba(255,255,255,0.2)', cursor: selectedStr ? 'pointer' : 'default', border: '1px solid transparent' }}
                    disabled={!selectedStr}
                    onMouseOver={e => { if (selectedStr) { e.currentTarget.style.background = 'rgba(248,113,113,0.1)'; e.currentTarget.style.borderColor = 'rgba(248,113,113,0.2)'; e.currentTarget.style.color = '#f87171'; } }}
                    onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.borderColor = 'transparent'; e.currentTarget.style.color = selectedStr ? 'rgba(248,113,113,0.75)' : 'rgba(255,255,255,0.2)'; }}
                >
                    日付をクリア
                </button>
            </div>
        </div>
    );
};

/* ─── InlineDatePicker ────────────────────────────────────────────────────── */
const WARNING_COLOR_MAP = {
    overdue: { bg: 'rgba(239,68,68,0.14)', border: 'rgba(239,68,68,0.55)', text: '#ef4444' },
    warn:    { bg: 'rgba(245,158,11,0.1)',  border: 'rgba(245,158,11,0.45)', text: '#f59e0b' },
};
const InlineDatePicker = ({ project, canInlineEdit, onDateChange, field = 'support_date', icon: IconComp = Calendar, useStatusColor = true, placeholder = '未設定', accentColor = null, warningLevel = null, warningPlaceholder = null }) => {
    const [showPicker, setShowPicker] = useState(false);
    const [pickerPos, setPickerPos] = useState({ top: undefined, bottom: undefined, left: 0 });
    const btnRef = useRef(null);
    const statusSc = STATUS_COLORS[project.status] || {};
    const value = project[field];
    const sc = useStatusColor
        ? statusSc
        : (accentColor
            ? { bg: accentColor.bg, border: accentColor.border, text: accentColor.text }
            : { bg: 'rgba(100,116,139,0.1)', border: 'rgba(100,116,139,0.35)', text: 'rgba(255,255,255,0.85)' });
    // 値が空のとき限定で警告色を適用
    const wc = !value && warningLevel ? WARNING_COLOR_MAP[warningLevel] : null;
    const effectiveBg = wc ? wc.bg : (value ? (sc.bg || 'rgba(255,255,255,0.04)') : 'rgba(255,255,255,0.02)');
    const effectiveBorder = wc ? wc.border : (value ? (sc.border || 'rgba(255,255,255,0.12)') : 'rgba(255,255,255,0.07)');
    const effectiveIconColor = wc ? wc.text : (sc.text || 'var(--primary)');
    const effectiveIconOpacity = value ? 0.65 : (wc ? 0.9 : 0.25);
    const placeholderColor = wc ? wc.text : 'rgba(255,255,255,0.15)';
    const placeholderText = wc ? (warningPlaceholder || placeholder) : placeholder;

    const openPicker = () => {
        if (!canInlineEdit) return;
        const rect = btnRef.current.getBoundingClientRect();
        const left = Math.min(rect.left, window.innerWidth - 280);
        const dropUp = rect.bottom > window.innerHeight / 2;
        if (dropUp) {
            setPickerPos({ top: undefined, bottom: window.innerHeight - rect.top + 6, left });
        } else {
            setPickerPos({ top: rect.bottom + 6, bottom: undefined, left });
        }
        setShowPicker(true);
    };

    const clearDate = () => {
        onDateChange(project, '');
        setShowPicker(false);
    };

    const handleXBtn = (e) => {
        e.stopPropagation();
        e.preventDefault();
        onDateChange(project, '');
    };

    const pickerRef = useRef(null);

    useEffect(() => {
        if (!showPicker) return;
        const handler = (e) => {
            if (pickerRef.current && pickerRef.current.contains(e.target)) return;
            setShowPicker(false);
        };
        document.addEventListener('mousedown', handler, true);
        return () => document.removeEventListener('mousedown', handler, true);
    }, [showPicker]);

    return (
        <>
            <div
                ref={btnRef}
                className="flex items-center rounded-xl gap-2 transition-all h-[38px] border select-none"
                style={{
                    minWidth: 148,
                    padding: '0 8px 0 12px',
                    background: effectiveBg,
                    border: `1px solid ${effectiveBorder}`,
                    cursor: canInlineEdit ? 'pointer' : 'default',
                }}
                onClick={openPicker}
            >
                <IconComp
                    size={14}
                    style={{ color: effectiveIconColor, opacity: effectiveIconOpacity }}
                    className="flex-shrink-0"
                />
                <span className="text-[12px] font-bold flex-1 text-left truncate" style={{ color: sc.text || '#fff' }}>
                    {value
                        ? value.replace(/\//g, '-')
                        : <span style={{ color: placeholderColor, fontWeight: wc ? 700 : 400, fontSize: '13px' }}>{placeholderText}</span>}
                </span>
                {canInlineEdit && value && (
                    <button
                        type="button"
                        onPointerDown={handleXBtn}
                        className="flex-shrink-0 flex items-center justify-center rounded-full transition-colors"
                        style={{ width: 22, height: 22, color: 'rgba(255,255,255,0.35)', marginRight: 2 }}
                        onMouseOver={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.15)'; e.currentTarget.style.color = 'rgba(255,255,255,0.8)'; }}
                        onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'rgba(255,255,255,0.35)'; }}
                        title="日付を解除"
                    >
                        <X size={11} />
                    </button>
                )}
            </div>

            {showPicker && canInlineEdit && createPortal(
                <div
                    ref={pickerRef}
                    className="fixed rounded-2xl border border-white/[0.1] shadow-2xl p-3"
                    style={{
                        top: pickerPos.top, bottom: pickerPos.bottom, left: pickerPos.left,
                        background: 'linear-gradient(135deg, #1a2540 0%, #151e35 100%)',
                        zIndex: 9999,
                        boxShadow: '0 16px 48px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.05)',
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <MiniCalendar
                        value={value}
                        onChange={(ds) => { onDateChange(project, ds); setShowPicker(false); }}
                        onClear={clearDate}
                    />
                </div>,
                document.body
            )}
        </>
    );
};

/* ─── ProjectRow (Memoized) ──────────────────────────────────────────────── */
const ProjectRow = React.memo(({
    project, isSelected, toggleSelection,
    updateProjectStatus, handleSupportDateChange, handleLineSuspendedDateChange, toggleMasterUpdate,
    toggleNoOnsite, openEditModal, openDetailModal,
    copyToClipboard, copiedId, isViewOnly, canInlineEdit
}) => {
    const rowClass =
        project.status === '対応済' ? 'row-completed' :
            project.status === '対応予定' ? 'row-planned' : '';

    // 電話休止日の警告レベル: 対応済かつ対応日ありで未休止のとき、対応日+1ヶ月で赤、それまで黄
    const lineSuspendWarning = (() => {
        if (project.line_suspended_date) return null;
        if (project.status !== '対応済' || !project.support_date) return null;
        const sd = new Date(project.support_date.replace(/-/g, '/'));
        if (isNaN(sd)) return null;
        const deadline = new Date(sd);
        deadline.setMonth(deadline.getMonth() + 1);
        return new Date() >= deadline ? 'overdue' : 'warn';
    })();

    const handleMasterClick = (e) => {
        e.stopPropagation();
        if (isViewOnly) return;
        toggleMasterUpdate(project.id);
    };

    const handleNoOnsiteClick = (e) => {
        e.stopPropagation();
        if (isViewOnly) return;
        toggleNoOnsite(project.id);
    };

    const formatMaintenanceMonth = (month) => {
        if (!month) return '---';
        return month.toString().split(',').map(m => `${m.trim()}月`).join(', ');
    };

    return (
        <tr className={`tr-hover-v13 ${rowClass}`}>
            <td className="px-4 py-0.5 text-center align-middle">
                <input type="checkbox" className="checkbox-v5" checked={isSelected} onChange={() => toggleSelection(project.id)} />
            </td>
            <td className="px-4 py-0.5 align-middle">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 900, fontFamily: 'Outfit, monospace', color: 'rgba(255,255,255,0.9)' }}>{project.id}</span>
                    <button
                        onClick={e => { e.stopPropagation(); copyToClipboard(project.id, 'id-' + project.id); }}
                        title="号機IDをコピー"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', display: 'flex', opacity: 0.4, transition: 'opacity 0.15s' }}
                        onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                        onMouseLeave={e => e.currentTarget.style.opacity = '0.4'}
                    >
                        {copiedId === 'id-' + project.id
                            ? <Check size={11} style={{ color: '#10b981' }} />
                            : <Copy size={11} style={{ color: 'rgba(255,255,255,0.6)' }} />
                        }
                    </button>
                </div>
            </td>
            <td className="px-4 py-0.5 align-middle">
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingTop: '6px', minWidth: '112px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 8px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: '#fff', letterSpacing: '0.02em', lineHeight: 1.5, overflowWrap: 'anywhere' }}>{project.name}</div>
                        {project.no_onsite && (
                            <span style={{
                                display: 'inline-flex', alignItems: 'center', flexShrink: 0,
                                padding: '2px 6px', borderRadius: '5px', lineHeight: 1,
                                fontSize: '9px', fontWeight: 800, letterSpacing: '0.06em',
                                color: '#fbbf24', background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)',
                            }}>遠隔</span>
                        )}
                        <button
                            onClick={e => { e.stopPropagation(); copyToClipboard(project.name, 'name-' + project.id); }}
                            title="物件名をコピー"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', display: 'flex', opacity: 0.4, transition: 'opacity 0.15s' }}
                            onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                            onMouseLeave={e => e.currentTarget.style.opacity = '0.4'}
                        >
                            {copiedId === 'name-' + project.id
                                ? <Check size={11} style={{ color: '#10b981' }} />
                                : <Copy size={11} style={{ color: 'rgba(255,255,255,0.6)' }} />
                            }
                        </button>
                    </div>
                    {project.address && (
                        <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.3)', marginTop: '4px', fontWeight: 500 }}>{project.address}</div>
                    )}
                </div>
            </td>
            <td className="px-4 py-0.5 nowrap-v12 text-center align-middle">
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', padding: '6px 0' }}>
                    <span style={{ fontSize: '12px', fontWeight: 800, fontFamily: 'Outfit, monospace', letterSpacing: '0.1em', color: 'rgba(0,242,255,0.85)' }}>{project.phone || '---'}</span>
                    <LineCategoryBadge category={lineCategoryOf(project)} />
                </div>
            </td>
            <td className="px-3 py-0.5 text-center align-middle">
                {project.maintenance_month
                    ? <div style={{ display: 'flex', flexWrap: 'nowrap', gap: '3px', justifyContent: 'center', alignItems: 'center' }}>
                        {project.maintenance_month.toString().split(',').map(m => m.trim()).filter(Boolean).map(m => (
                            <span key={m} style={{
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                minWidth: '26px', padding: '2px 4px', borderRadius: '5px',
                                fontSize: '12px', fontWeight: 700, fontFamily: 'Outfit, monospace',
                                background: 'rgba(255,255,255,0.05)',
                                border: '1px solid rgba(255,255,255,0.08)',
                                color: 'rgba(255,255,255,0.55)',
                                letterSpacing: '0',
                                flexShrink: 0,
                            }}>
                                {m}
                            </span>
                        ))}
                    </div>
                    : <span style={{ fontSize: '13px', color: 'rgba(255,255,255,0.2)' }}>---</span>
                }
            </td>
            <td className="px-4 py-0.5 text-center align-middle">
                <GlassDropdown 
                    value={project.status} 
                    onChange={(val) => updateProjectStatus(project.id, val)} 
                    options={['未対応', '対応予定', '対応済', 'リスケ']} 
                    disabled={!canInlineEdit} 
                    useStatusColor 
                    isWarning={project.status === '対応予定' && !project.support_date}
                />
            </td>
            <td className="px-4 py-0.5 text-center align-middle">
                <div className="flex justify-center">
                    <InlineDatePicker
                        project={project}
                        canInlineEdit={canInlineEdit}
                        onDateChange={handleSupportDateChange}
                    />
                </div>
            </td>
            <td className="px-4 py-0.5 text-center align-middle">
                <div className="flex items-center justify-center">
                    <button
                        onClick={handleNoOnsiteClick}
                        title={project.no_onsite ? '現地対応なし（遠隔のみでOK）' : '現地対応あり'}
                        className={`btn-square-v9 flex items-center justify-center transition-all ${project.no_onsite
                            ? 'border-[#f59e0b]/80 bg-[#f59e0b]/05 text-[#f59e0b] scale-105'
                            : 'bg-white/5 text-white/20 border-white/5 hover:bg-white/10 hover:text-white/40'}`}
                        style={{
                            width: '38px', height: '38px', borderRadius: '10px',
                            filter: project.no_onsite ? 'drop-shadow(0 0 5px rgba(245, 158, 11, 0.6))' : 'none',
                            boxShadow: project.no_onsite ? 'inset 0 0 10px rgba(245, 158, 11, 0.3)' : 'none'
                        }}
                        disabled={isViewOnly}
                    >
                        <MapPinOff
                            size={17}
                            style={{
                                color: project.no_onsite ? '#fbbf24' : undefined,
                                filter: project.no_onsite
                                    ? 'drop-shadow(0 0 2px rgba(251, 191, 36, 0.95)) drop-shadow(0 0 6px rgba(245, 158, 11, 0.4))'
                                    : 'none'
                            }}
                        />
                    </button>
                </div>
            </td>
            <td className="px-4 py-0.5 text-center align-middle">
                <div className="flex items-center justify-center">
                    <button
                        onClick={handleMasterClick}
                        className={`btn-square-v9 flex items-center justify-center transition-all ${project.master_update_done
                            ? 'border-[#a855f7]/80 bg-[#a855f7]/05 text-[#a855f7] scale-105'
                            : 'bg-white/5 text-white/20 border-white/5 hover:bg-white/10 hover:text-white/40'}`}
                        style={{
                            width: '38px', height: '38px', borderRadius: '10px',
                            filter: project.master_update_done ? 'drop-shadow(0 0 5px rgba(168, 85, 247, 0.6))' : 'none',
                            boxShadow: project.master_update_done ? 'inset 0 0 10px rgba(168, 85, 247, 0.3)' : 'none'
                        }}
                        disabled={isViewOnly}
                    >
                        <FileCheck
                            size={17}
                            style={{
                                color: project.master_update_done ? '#c084fc' : undefined,
                                filter: project.master_update_done
                                    ? 'drop-shadow(0 0 2px rgba(192, 132, 252, 0.95)) drop-shadow(0 0 6px rgba(168, 85, 247, 0.4))'
                                    : 'none'
                            }}
                        />
                    </button>
                </div>
            </td>
            <td className="px-4 py-0.5 text-center align-middle">
                <div className="flex justify-center">
                    <InlineDatePicker
                        project={project}
                        canInlineEdit={canInlineEdit}
                        onDateChange={handleLineSuspendedDateChange}
                        field="line_suspended_date"
                        icon={PhoneOff}
                        useStatusColor={false}
                        placeholder="未休止"
                        accentColor={{
                            bg: 'rgba(244,114,182,0.08)',
                            border: 'rgba(244,114,182,0.35)',
                            text: '#f472b6',
                        }}
                        warningLevel={lineSuspendWarning}
                        warningPlaceholder={lineSuspendWarning === 'overdue' ? '⚠ 1ヶ月超過' : '⚠ 未休止'}
                    />
                </div>
            </td>
            <td className="px-4 py-0.5 align-middle">
                <div className="flex items-center justify-end gap-2">
                    <button className="btn-square-v9 flex items-center justify-center bg-white/5 hover:bg-white/10 text-white/60 transition-colors" style={{ width: '38px', height: '38px', borderRadius: '10px' }} onClick={(e) => { e.stopPropagation(); openEditModal(project); }} disabled={isViewOnly}><Edit size={14} /></button>
                    <button className="btn-square-v9 flex items-center justify-center bg-white/5 hover:bg-white/10 text-white/60 transition-colors" style={{ width: '38px', height: '38px', borderRadius: '10px' }} onClick={(e) => { e.stopPropagation(); openDetailModal(project); }}><Info size={14} /></button>
                </div>
            </td>
        </tr>
    );
});


/* ─── MenuButton（出力・取込の種類を選ぶメニュー） ─────────────────────── */
const MenuButton = ({ icon, label, title, color, items, disabled = false }) => {
    const [isOpen, setIsOpen] = useState(false);
    const rootRef = useRef(null);
    useEffect(() => {
        if (!isOpen) return undefined;
        const onPointerDown = (e) => { if (!rootRef.current?.contains(e.target)) setIsOpen(false); };
        const onKeyDown = (e) => { if (e.key === 'Escape') setIsOpen(false); };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [isOpen]);
    return (
        <div ref={rootRef} style={{ position: 'relative', flexShrink: 0 }}>
            <button
                onClick={() => !disabled && setIsOpen(v => !v)}
                title={title}
                disabled={disabled}
                style={{
                    display: 'flex', alignItems: 'center', gap: '6px',
                    padding: '8px 12px 8px 14px', borderRadius: '13px', cursor: disabled ? 'not-allowed' : 'pointer',
                    background: `rgba(${color},0.07)`, border: `1px solid rgba(${color},0.2)`,
                    color: `rgb(${color})`, fontSize: '12px', fontWeight: 800, lineHeight: 1.4,
                    letterSpacing: '0.06em', transition: 'background 0.2s', opacity: disabled ? 0.4 : 1,
                }}
                onMouseEnter={e => { if (!disabled) e.currentTarget.style.background = `rgba(${color},0.15)`; }}
                onMouseLeave={e => { e.currentTarget.style.background = `rgba(${color},0.07)`; }}
            >
                {React.createElement(icon, { size: 13 })}
                {label}
                <ChevronDown size={13} style={{ transition: 'transform 0.2s', transform: isOpen ? 'rotate(180deg)' : 'none' }} />
            </button>
            <AnimatePresence>
                {isOpen && (
                    <>
                        <motion.div
                            initial={{ opacity: 0, y: -8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.96 }}
                            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
                            className="motion-select-panel-v13"
                            style={{ right: 'auto', minWidth: '260px', top: 'calc(100% + 8px)' }}
                        >
                            {items.map(item => item.section ? (
                                <div key={item.key} style={{ padding: '8px 12px 4px', fontSize: '10px', fontWeight: 800, color: 'rgba(255,255,255,0.35)', letterSpacing: '0.12em', lineHeight: 1.4 }}>
                                    {item.section}
                                </div>
                            ) : (
                                <div
                                    key={item.key}
                                    className="motion-option-v13"
                                    onClick={() => { setIsOpen(false); item.onClick(); }}
                                    style={{ display: 'flex', alignItems: 'center', gap: '10px', lineHeight: 1.4 }}
                                >
                                    {item.icon && <item.icon size={16} style={{ flexShrink: 0, color: item.iconColor }} />}
                                    <span style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                        <span style={{ color: '#fff' }}>{item.label}</span>
                                        {item.sub && <span style={{ fontSize: '10px', fontWeight: 600, color: 'rgba(255,255,255,0.45)' }}>{item.sub}</span>}
                                    </span>
                                </div>
                            ))}
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </div>
    );
};

/* ─── LineImportPreview（回線解約用の取込プレビュー） ───────────────────── */
const LINE_GRID = '120px 90px minmax(160px, 1fr) 240px 220px 150px';
const ValueChange = ({ changed, from, to }) => (
    changed ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, fontFamily: '"BIZ UDGothic","BIZ UDゴシック",monospace', fontSize: '12px', lineHeight: 1.5 }}>
            <span style={{ color: 'rgba(255,255,255,0.35)', textDecoration: from ? 'line-through' : 'none' }}>{from || '空'}</span>
            <ArrowRight size={12} style={{ color: 'rgba(255,255,255,0.35)', flexShrink: 0 }} />
            <span style={{ color: to ? '#60a5fa' : '#f87171', fontWeight: 800 }}>{to || '空'}</span>
        </div>
    ) : (
        <span style={{ fontFamily: '"BIZ UDGothic","BIZ UDゴシック",monospace', fontSize: '12px', color: 'rgba(255,255,255,0.45)', lineHeight: 1.5 }}>{to || '—'}</span>
    )
);
const previewBadge = (bg, color, border) => ({
    display: 'inline-flex', alignItems: 'center', gap: '6px', height: 24, padding: '0 8px', fontSize: '10px', fontWeight: 800,
    borderRadius: '6px', background: bg, color, border: `1px solid ${border}`, lineHeight: 1, whiteSpace: 'nowrap',
});
const chipStyle = (bg, border, color) => ({ padding: '8px 14px', borderRadius: '10px', background: bg, border: `1px solid ${border}`, fontSize: '12px', fontWeight: 700, color, lineHeight: 1.4 });
const LineImportPreview = ({ preview, importing, onClose, onSetAction, onSetAll, onExecute }) => {
    const rows = preview.rows;
    const count = (a) => rows.filter(r => r.action === a).length;
    const updateCount = count('update');
    const skipCount = count('skip');
    const nochangeCount = count('nochange');
    const errorCount = count('error');
    const clearCount = rows.filter(r => r.action === 'update' && r.clearsDate).length;
    const toggleBtn = (active, activeColor) => ({
        padding: '5px 10px', fontSize: '10px', fontWeight: 800, borderRadius: '6px', lineHeight: 1.4,
        background: active ? `rgba(${activeColor},0.2)` : 'rgba(255,255,255,0.03)',
        border: active ? `1px solid rgba(${activeColor},0.5)` : '1px solid rgba(255,255,255,0.1)',
        color: active ? `rgb(${activeColor})` : 'rgba(255,255,255,0.55)',
        cursor: importing ? 'not-allowed' : 'pointer',
    });
    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="absolute inset-0 bg-black/90 backdrop-blur-xl"
                onClick={() => !importing && onClose()} />
            <motion.div initial={{ scale: 0.92, opacity: 0, y: 24 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.92, opacity: 0, y: 24 }}
                transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
                className="glass-panel w-full max-w-6xl relative z-[1001]"
                style={{ padding: '2rem', display: 'flex', flexDirection: 'column', maxHeight: '85vh' }}>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem' }}>
                    <div>
                        <h2 style={{ fontSize: '24px', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em', lineHeight: 1.4 }}>
                            回線解約用 取込 <span style={{ color: '#3b82f6' }}>プレビュー</span>
                        </h2>
                        <p style={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)', fontWeight: 700, marginTop: '6px', lineHeight: 1.5 }}>
                            {preview.fileName}（{preview.format}）— 回線番号と休止日だけを更新します。物件の追加・ほかの項目の変更はしません
                        </p>
                    </div>
                    <button className="icon-btn hover:bg-white/10" onClick={() => !importing && onClose()} disabled={importing}><X size={18} /></button>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem' }}>
                    <div style={chipStyle('rgba(255,255,255,0.04)', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0.85)')}>合計 <span style={{ color: '#fff', fontSize: '14px' }}>{rows.length}</span> 件</div>
                    <div style={chipStyle('rgba(59,130,246,0.1)', 'rgba(59,130,246,0.3)', '#60a5fa')}>更新 <span style={{ fontSize: '14px' }}>{updateCount}</span> 件</div>
                    {skipCount > 0 && <div style={chipStyle('rgba(255,255,255,0.03)', 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0.7)')}>スキップ <span style={{ fontSize: '14px' }}>{skipCount}</span> 件</div>}
                    <div style={chipStyle('rgba(255,255,255,0.03)', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0.45)')}>変更なし <span style={{ fontSize: '14px' }}>{nochangeCount}</span> 件</div>
                    {clearCount > 0 && <div style={chipStyle('rgba(245,158,11,0.12)', 'rgba(245,158,11,0.4)', '#f59e0b')}>休止日を削除 <span style={{ fontSize: '14px' }}>{clearCount}</span> 件</div>}
                    {errorCount > 0 && <div style={chipStyle('rgba(239,68,68,0.12)', 'rgba(239,68,68,0.4)', '#f87171')}>エラー <span style={{ fontSize: '14px' }}>{errorCount}</span> 件（取込しません）</div>}
                    {(updateCount + skipCount) > 1 && (
                        <div style={{ marginLeft: 'auto', display: 'flex', gap: '6px' }}>
                            <button onClick={() => onSetAll('update')} disabled={importing} style={toggleBtn(false, '96,165,250')}>全て更新</button>
                            <button onClick={() => onSetAll('skip')} disabled={importing} style={toggleBtn(false, '255,255,255')}>全てスキップ</button>
                        </div>
                    )}
                </div>

                <div style={{ flex: 1, overflow: 'auto', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '12px', background: 'rgba(0,0,0,0.2)' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: LINE_GRID, gap: '10px', padding: '10px 14px', position: 'sticky', top: 0, zIndex: 1, background: 'rgba(20,20,30,0.95)', backdropFilter: 'blur(8px)', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: '10px', fontWeight: 800, color: 'rgba(255,255,255,0.4)', letterSpacing: '0.12em', lineHeight: 1.4 }}>
                        <div>状態</div>
                        <div>号機ID</div>
                        <div>物件名</div>
                        <div>回線番号</div>
                        <div>休止日</div>
                        <div style={{ textAlign: 'right' }}>処理</div>
                    </div>
                    {rows.map((r, idx) => {
                        const isError = r.action === 'error';
                        const isNoChange = r.action === 'nochange';
                        const isSkip = r.action === 'skip';
                        return (
                            <div key={idx} style={{
                                display: 'grid', gridTemplateColumns: LINE_GRID, gap: '6px 10px', padding: '10px 14px', alignItems: 'center',
                                borderBottom: '1px solid rgba(255,255,255,0.04)',
                                opacity: (isNoChange || isSkip) ? 0.5 : 1,
                                background: isError ? 'rgba(239,68,68,0.06)' : 'transparent',
                            }}>
                                <div>
                                    {isError ? <span style={previewBadge('rgba(239,68,68,0.15)', '#f87171', 'rgba(239,68,68,0.4)')}>{r.where}</span>
                                        : isNoChange ? <span style={previewBadge('rgba(255,255,255,0.04)', 'rgba(255,255,255,0.5)', 'rgba(255,255,255,0.12)')}>変更なし</span>
                                        : <span style={previewBadge('rgba(59,130,246,0.13)', '#60a5fa', 'rgba(59,130,246,0.35)')}>変更あり</span>}
                                </div>
                                <div style={{ fontSize: '12px', fontWeight: 700, color: '#fff', fontFamily: '"BIZ UDGothic","BIZ UDゴシック",monospace', overflowWrap: 'anywhere', lineHeight: 1.5 }}>{r.unit_id || '—'}</div>
                                <div style={{ fontSize: '12px', fontWeight: 600, color: 'rgba(255,255,255,0.85)', overflowWrap: 'anywhere', lineHeight: 1.5, minWidth: 0 }}>
                                    {r.existing?.name || r.name || <span style={{ color: 'rgba(255,255,255,0.3)' }}>—</span>}
                                </div>
                                <div style={{ minWidth: 0 }}>{!isError && <ValueChange changed={r.phoneChanged} from={r.curPhone} to={r.phone} />}</div>
                                <div style={{ minWidth: 0 }}>{!isError && <ValueChange changed={r.dateChanged} from={r.curDate} to={r.line_suspended_date} />}</div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                                    {isError ? <span style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(248,113,113,0.85)', letterSpacing: '0.1em' }}>取込しない</span>
                                        : isNoChange ? <span style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(255,255,255,0.35)' }}>—</span>
                                        : (
                                            <>
                                                <button onClick={() => onSetAction(idx, 'update')} disabled={importing} style={toggleBtn(r.action === 'update', '96,165,250')}>更新</button>
                                                <button onClick={() => onSetAction(idx, 'skip')} disabled={importing} style={toggleBtn(r.action === 'skip', '255,255,255')}>スキップ</button>
                                            </>
                                        )}
                                </div>
                                {(r.errors.length > 0 || r.warnings.length > 0) && (
                                    <ul style={{ gridColumn: '2 / -1', margin: 0, padding: 0, listStyle: 'none', fontSize: '11px', fontWeight: 600, lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                                        {r.errors.map((msg, i) => <li key={`e${i}`} style={{ color: '#f87171' }}>{msg}</li>)}
                                        {r.warnings.map((msg, i) => <li key={`w${i}`} style={{ color: '#f59e0b' }}>{msg}</li>)}
                                    </ul>
                                )}
                            </div>
                        );
                    })}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginTop: '1.25rem', gap: '10px' }}>
                    <button onClick={onClose} disabled={importing}
                        style={{ padding: '10px 20px', fontSize: '12px', fontWeight: 800, borderRadius: '10px', lineHeight: 1.4, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.85)', cursor: importing ? 'not-allowed' : 'pointer' }}>
                        キャンセル
                    </button>
                    <button onClick={onExecute} disabled={importing || updateCount === 0}
                        className="premium-btn-primary"
                        style={{ padding: '10px 24px', fontSize: '12px', fontWeight: 800, lineHeight: 1.4, opacity: (importing || updateCount === 0) ? 0.5 : 1, cursor: (importing || updateCount === 0) ? 'not-allowed' : 'pointer' }}>
                        {importing ? '更新中...' : `${updateCount}件を更新`}
                    </button>
                </div>
            </motion.div>
        </div>
    );
};

/* ─── GlassDropdown ─────────────────────────────────────────────────────── */
const GlassDropdown = ({ value, onChange, options, labelPrefix = '', disabled = false, useStatusColor = false, isWarning = false, triggerStyle = null }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [dropUp, setDropUp] = useState(false);
    const triggerRef = useRef(null);
    const sc = useStatusColor ? STATUS_COLORS[value] : null;
    const textColor = isWarning ? '#ef4444' : (sc ? sc.text : undefined);

    const handleToggle = useCallback(() => {
        if (disabled) return;
        if (!isOpen && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            setDropUp(rect.bottom > window.innerHeight * 0.55);
        }
        setIsOpen(prev => !prev);
    }, [disabled, isOpen]);

    const panelStyle = dropUp
        ? { top: 'auto', bottom: 'calc(100% + 6px)' }
        : {};

    const motionProps = dropUp
        ? { initial: { opacity: 0, y: 8, scale: 0.96 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: 8, scale: 0.96 } }
        : { initial: { opacity: 0, y: -8, scale: 0.96 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: -8, scale: 0.96 } };

    return (
        <div className="motion-dropdown-container-v13">
            <div
                ref={triggerRef}
                className={`motion-select-trigger-v13 active-click ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                style={{ ...triggerStyle, ...(sc ? { background: sc.bg, borderColor: sc.border, color: textColor } : { color: textColor }) }}
                onClick={handleToggle}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {sc && <div style={{ width: 6, height: 6, borderRadius: '50%', background: sc.dot, boxShadow: `0 0 6px ${sc.dot}`, flexShrink: 0 }} />}
                    <span>{labelPrefix}{value}</span>
                </div>
                <ChevronDown size={14} className={`transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
            </div>
            <AnimatePresence>
                {isOpen && (
                    <>
                        <div className="fixed inset-0 z-[99]" onClick={() => setIsOpen(false)} />
                        <motion.div
                            {...motionProps}
                            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
                            className="motion-select-panel-v13"
                            style={panelStyle}
                        >
                            {options.map((opt) => {
                                const optSc = useStatusColor ? STATUS_COLORS[opt] : null;
                                return (
                                    <div
                                        key={opt}
                                        className={`motion-option-v13 ${value === opt ? 'selected' : ''}`}
                                        style={optSc ? { color: value === opt ? optSc.text : undefined } : {}}
                                        onClick={() => { onChange(opt); setIsOpen(false); }}
                                    >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            {optSc && <div style={{ width: 6, height: 6, borderRadius: '50%', background: optSc.dot, flexShrink: 0 }} />}
                                            {opt}
                                        </div>
                                    </div>
                                );
                            })}
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </div>
    );
};

/* ─── SortIcon ──────────────────────────────────────────────────────────── */
const SortIcon = ({ columnKey, sortConfig }) => {
    if (sortConfig.key !== columnKey) return <ArrowUpDown size={12} className="inline ml-1 opacity-20" />;
    return sortConfig.direction === 'asc'
        ? <ArrowUp size={12} className="inline ml-1 text-primary" />
        : <ArrowDown size={12} className="inline ml-1 text-primary" />;
};

/* ─── FormField helper ──────────────────────────────────────────────────── */
const Field = ({ label, required, children }) => (
    <div className="space-y-2">
        <label style={{
            fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.3)',
            textTransform: 'uppercase', letterSpacing: '0.18em', display: 'flex', alignItems: 'center', gap: '6px'
        }}>
            {label}
            {required && <span style={{ color: '#f87171', fontSize: '10px' }}>*</span>}
        </label>
        {children}
    </div>
);

const inputStyle = {
    width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: '13px', padding: '12px 16px', fontSize: '12px', color: '#fff',
    outline: 'none', fontFamily: 'Outfit, sans-serif', fontWeight: 600,
    transition: 'border-color 0.2s',
};

/* ─── ProjectList ───────────────────────────────────────────────────────── */
const ProjectList = () => {
    const {
        projects, setProjects,
        updateProjectStatus: originalUpdateProjectStatus,
        updateProjectField, toggleMasterUpdate, toggleNoOnsite,
        selectedIds, setSelectedIds, toggleSelection,
        licenseCount, licenseRemaining, setLicenseCount,
        user,
        addProject, updateProject, deleteProject,
        fetchProjects, updateProjectLineInfo,
    } = useApp();

    const [searchTerm, setSearchTerm] = useState('');

    // 一覧の見出し行は絞り込み欄のすぐ下で止める。高さは画面幅や件数表示で変わるので実測して CSS 変数に入れる
    const filterPanelRef = useRef(null);
    useLayoutEffect(() => {
        const el = filterPanelRef.current;
        if (!el) return undefined;
        const update = () => {
            const top = parseFloat(getComputedStyle(el).top) || 0;
            document.documentElement.style.setProperty('--table-sticky-top', `${top + el.getBoundingClientRect().height}px`);
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        window.addEventListener('resize', update);
        return () => {
            ro.disconnect();
            window.removeEventListener('resize', update);
        };
    }, []);

    const updateProjectStatus = useCallback((id, status) => {
        const project = projects.find(p => p.id === id);
        if (status === '対応済') {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const hasDate = !!project?.support_date;
            const pDate = hasDate ? new Date(project.support_date.replace(/-/g, '/')) : null;
            if (pDate) pDate.setHours(0, 0, 0, 0);

            if (!hasDate) {
                if (!window.confirm('対応日が設定されていませんが、対応済に設定してよろしいですか？')) return;
            } else if (pDate.getTime() < today.getTime()) {
                if (!window.confirm('対応日が過去の日付ですが、対応済に設定してよろしいですか？')) return;
            }
        }
        originalUpdateProjectStatus(id, status);
    }, [originalUpdateProjectStatus, projects]);

    const isViewOnly = !canEditProjects(user?.dm_role);
    const isEditor = hasRole(user?.dm_role, 'Editor');
    const canInlineEdit = !isViewOnly && !isEditor;
    const [statusFilter, setStatusFilter] = useState('すべて');
    const [bulkClearChoice, setBulkClearChoice] = useState(false);
    useEffect(() => { if (selectedIds.length === 0) setBulkClearChoice(false); }, [selectedIds]);
    const [masterFilter, setMasterFilter] = useState('すべて');
    const [lineSuspendedFilter, setLineSuspendedFilter] = useState('すべて');
    const [lineFilter, setLineFilter] = useState('すべて');
    const [onsiteFilter, setOnsiteFilter] = useState('すべて');
    const [sortConfig, setSortConfig] = useState(() => {
        try { const s = localStorage.getItem('dm_sort_config'); return s ? JSON.parse(s) : { key: 'id', direction: 'asc' }; } catch { return { key: 'id', direction: 'asc' }; }
    });

    /* ─── Long Press Hook ── */
    const useLongPress = (callback, ms = 100) => {
        const timerRef = useRef(null);
        const intervalRef = useRef(null);

        const stop = useCallback(() => {
            if (timerRef.current) clearTimeout(timerRef.current);
            if (intervalRef.current) clearInterval(intervalRef.current);
        }, []);

        const start = useCallback(() => {
            callback(); // 初期クリック分
            timerRef.current = setTimeout(() => {
                intervalRef.current = setInterval(() => {
                    callback();
                }, ms);
            }, 500); // 500ms長押しで連続増減開始
        }, [callback, ms]);

        useEffect(() => {
            return stop;
        }, [stop]);

        return {
            onMouseDown: start,
            onMouseUp: stop,
            onMouseLeave: stop,
            onTouchStart: start,
            onTouchEnd: stop,
        };
    };

    const pressMinus = useLongPress(() => setLicenseCount(c => Math.max(0, c - 1)));
    const pressPlus = useLongPress(() => setLicenseCount(c => c + 1));


    /* ─── Modals ── */
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
    const [editingProject, setEditingProject] = useState({
        id: '',
        name: '',
        address: '',
        phone: '',
        locker_type: '',
        maintenance_month: '',
        program_version: '',
        status: '未対応',
        support_date: '',
        line_suspended_date: '',
        master_update_done: false,
        no_onsite: false
    });
    const [detailProject, setDetailProject] = useState(null);

    /* ─── New project form ── */
    const emptyNew = { unit_id: '', name: '', phone: '', locker_type: '', maintenance_month: '', status: '未対応', support_date: '', line_suspended_date: '', master_update_done: false, no_onsite: false };
    const [newProject, setNewProject] = useState(emptyNew);

    /* ─── Sort ── */
    const handleSort = (key) => {
        setSortConfig(prev => ({ key, direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc' }));
    };

    useEffect(() => {
        try { localStorage.setItem('dm_sort_config', JSON.stringify(sortConfig)); } catch {}
    }, [sortConfig]);

    const sortedProjects = useMemo(() => {
        const list = [...projects];
        list.sort((a, b) => {
            if (sortConfig.key === 'id') {
                const nA = parseInt(a.id, 10) || 0;
                const nB = parseInt(b.id, 10) || 0;
                return sortConfig.direction === 'asc' ? nA - nB : nB - nA;
            }
            if (sortConfig.key === 'support_date') {
                const dA = a.support_date ? new Date(a.support_date.replace(/-/g, '/')) : new Date(0);
                const dB = b.support_date ? new Date(b.support_date.replace(/-/g, '/')) : new Date(0);
                return sortConfig.direction === 'asc' ? dA - dB : dB - dA;
            }
            if (sortConfig.key === 'line_suspended_date') {
                const dA = a.line_suspended_date ? new Date(a.line_suspended_date.replace(/-/g, '/')) : new Date(0);
                const dB = b.line_suspended_date ? new Date(b.line_suspended_date.replace(/-/g, '/')) : new Date(0);
                return sortConfig.direction === 'asc' ? dA - dB : dB - dA;
            }
            if (sortConfig.key === 'master_update_done' || sortConfig.key === 'no_onsite') {
                return sortConfig.direction === 'asc'
                    ? (a[sortConfig.key] ? 1 : 0) - (b[sortConfig.key] ? 1 : 0)
                    : (b[sortConfig.key] ? 1 : 0) - (a[sortConfig.key] ? 1 : 0);
            }
            if (sortConfig.key === 'maintenance_month') {
                const getFirstMonth = (m) => {
                    if (!m) return 99;
                    const match = m.toString().match(/\d+/);
                    return match ? parseInt(match[0], 10) : 99;
                };
                const mA = getFirstMonth(a.maintenance_month);
                const mB = getFirstMonth(b.maintenance_month);
                return sortConfig.direction === 'asc' ? mA - mB : mB - mA;
            }
            const vA = a[sortConfig.key] || '', vB = b[sortConfig.key] || '';
            return sortConfig.direction === 'asc' ? vA.localeCompare(vB) : vB.localeCompare(vA);
        });
        return list;
    }, [projects, sortConfig]);

    const filteredProjects = useMemo(() => sortedProjects.filter(p => {
        const t = searchTerm.toLowerCase();
        const matchSearch = p.id?.toLowerCase().includes(t) || p.name?.toLowerCase().includes(t) || p.address?.toLowerCase().includes(t) || p.phone?.includes(t) || (p.maintenance_month?.toString().split(',').map(x => `${x.trim()}月`).join(', ').toLowerCase().includes(t) ?? false);
        const matchStatus = statusFilter === 'すべて'
            ? true
            : statusFilter === '対応済以外'
                ? p.status !== '対応済'
                : p.status === statusFilter;
        const matchMaster = masterFilter === 'すべて' || (masterFilter === '未完了' ? !p.master_update_done : p.master_update_done);
        const matchLineSuspended = (() => {
            if (lineSuspendedFilter === 'すべて') return true;
            if (lineSuspendedFilter === '休止済') return !!p.line_suspended_date;
            if (lineSuspendedFilter === '1ヶ月超過') {
                if (p.line_suspended_date || p.status !== '対応済' || !p.support_date) return false;
                const sd = new Date(p.support_date.replace(/-/g, '/'));
                if (isNaN(sd)) return false;
                const deadline = new Date(sd);
                deadline.setMonth(deadline.getMonth() + 1);
                return new Date() >= deadline;
            }
            return !p.line_suspended_date;
        })();
        const category = lineCategoryOf(p);
        const matchLine = lineFilter === 'すべて' || (lineFilter === 'フルタイム光以外' ? category !== 'フルタイム光' : category === lineFilter);
        const matchOnsite = onsiteFilter === 'すべて' || (onsiteFilter === '現地なしのみ' ? !!p.no_onsite : !p.no_onsite);
        return matchSearch && matchStatus && matchMaster && matchLineSuspended && matchLine && matchOnsite;
    }), [sortedProjects, searchTerm, statusFilter, masterFilter, lineSuspendedFilter, lineFilter, onsiteFilter]);

    /* ─── License stats ── */
    const masterDoneCount = useMemo(() => projects.filter(p => p.master_update_done).length, [projects]);
    // const licenseRemaining = licenseCount > 0 ? licenseCount - masterDoneCount : null; // This is now from useApp

    /* ─── Pagination ── */
    const PAGE_SIZE = 50;
    const [currentPage, setCurrentPage] = useState(1);
    const [isShowingAll, setIsShowingAll] = useState(false);
    const totalPages = isShowingAll ? 1 : Math.ceil(filteredProjects.length / PAGE_SIZE);
    const pagedProjects = useMemo(() => {
        if (isShowingAll) return filteredProjects;
        const start = (currentPage - 1) * PAGE_SIZE;
        return filteredProjects.slice(start, start + PAGE_SIZE);
    }, [filteredProjects, currentPage, isShowingAll]);

    // フィルター変更時はページ1に戻す
    React.useEffect(() => { setCurrentPage(1); }, [searchTerm, statusFilter, masterFilter, lineSuspendedFilter, lineFilter, onsiteFilter]);

    /* ─── Export ── */
    const exportFile = async (kind, format) => {
        try {
            const label = lineFilter === 'すべて' ? '' : lineFilter;
            if (format === 'xlsx') await exportProjectsXlsx(filteredProjects, kind, label);
            else exportProjectsCsv(filteredProjects, kind, label);
        } catch (err) {
            alert(`出力に失敗しました: ${err.message || err}`);
        }
    };
    const exportMenuItems = Object.entries(FILE_KINDS).flatMap(([kind, def]) => [
        { key: `${kind}-section`, section: def.label },
        { key: `${kind}-csv`, label: 'CSV', sub: '1つのファイルにまとめて出力', icon: FileText, iconColor: '#10b981', onClick: () => exportFile(kind, 'csv') },
        { key: `${kind}-xlsx`, label: 'Excel', sub: '「関東」「関東以外」のシートに分けて出力', icon: FileSpreadsheet, iconColor: '#10b981', onClick: () => exportFile(kind, 'xlsx') },
    ]);

    /* ─── Import ── */
    const importFileRef = useRef(null);
    const importKindRef = useRef('full');
    const [importPreview, setImportPreview] = useState(null);
    const [importing, setImporting] = useState(false);
    const openImport = (kind) => {
        importKindRef.current = kind;
        importFileRef.current?.click();
    };
    const importMenuItems = Object.entries(FILE_KINDS).map(([kind, def]) => ({
        key: kind,
        label: def.label,
        sub: kind === 'line' ? '登録済みの号機の回線番号・休止日だけを更新' : '物件の追加・上書き（CSV / Excel）',
        icon: kind === 'line' ? PhoneOff : FileSpreadsheet,
        iconColor: '#60a5fa',
        onClick: () => openImport(kind),
    }));
    const FULL_CLEARABLE_FIELDS = [['address', '住所'], ['phone', '電話番号'], ['maintenance_month', 'メンテ月'], ['support_date', '対応日'], ['locker_type', 'ロッカータイプ'], ['notes', '備考'], ['line_suspended_date', '電話休止日']];
    const findExisting = (unitId) => projects.find(p => p.unit_id === unitId || p.id === unitId) || null;
    const buildLinePreviewRow = (r) => {
        const existing = r.unit_id ? findExisting(r.unit_id) : null;
        const errors = [...r.errors];
        if (!errors.length && !existing) errors.push('アプリに登録されていない号機IDです（回線解約用では物件を追加できません）');
        if (errors.length) return { ...r, errors, existing, warnings: [], action: 'error' };
        const curPhone = existing.phone || '';
        const curDate = existing.line_suspended_date || '';
        const phoneChanged = r.phone !== curPhone;
        const dateChanged = r.line_suspended_date !== curDate;
        const warnings = [];
        if (r.name && r.name !== existing.name) warnings.push(`物件名がアプリの登録（${existing.name}）と違います。物件名は変更しません`);
        if (phoneChanged && !r.phone) warnings.push(`回線番号が空欄なので、登録済みの回線番号（${curPhone}）を削除します`);
        const clearsDate = dateChanged && !r.line_suspended_date;
        if (clearsDate) warnings.push(`休止日が空欄なので、登録済みの休止日（${curDate}）を削除します`);
        return {
            ...r, errors, existing, warnings, curPhone, curDate, phoneChanged, dateChanged, clearsDate,
            clearedFields: [...(phoneChanged && !r.phone ? ['回線番号'] : []), ...(clearsDate ? ['休止日'] : [])],
            action: (phoneChanged || dateChanged) ? 'update' : 'nochange',
        };
    };
    const handleImportFile = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        const kind = importKindRef.current;
        let result;
        try {
            result = await readImportFile(file, kind);
        } catch (err) {
            alert(err instanceof ImportFileError ? `取り込めません\n\n${err.message}` : `ファイルの読み込みに失敗しました: ${err.message || err}`);
            return;
        }
        const rows = kind === 'line'
            ? result.rows.map(buildLinePreviewRow)
            : result.rows.map(r => {
                const existing = findExisting(r.unit_id);
                const clearedFields = existing
                    ? FULL_CLEARABLE_FIELDS.filter(([key]) => String(existing[key] ?? '').trim() !== '' && !r[key]).map(([, label]) => label)
                    : [];
                return {
                    ...r,
                    clearedFields,
                    isDuplicate: !!existing,
                    existing,
                    action: r.errors.length ? 'error' : (existing ? 'skip' : 'add'),
                };
            });
        setImportPreview({ kind, fileName: file.name, format: result.format, rows });
    };
    const setImportRowAction = (idx, action) => {
        setImportPreview(prev => {
            if (!prev || ['error', 'nochange'].includes(prev.rows[idx].action)) return prev;
            const rows = prev.rows.slice();
            rows[idx] = { ...rows[idx], action };
            return { ...prev, rows };
        });
    };
    const setAllDuplicatesAction = (action) => {
        setImportPreview(prev => {
            if (!prev) return prev;
            const rows = prev.rows.map(r => (r.isDuplicate && r.action !== 'error') ? { ...r, action } : r);
            return { ...prev, rows };
        });
    };
    const withTimeout = (promise, ms = 15000) => Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('タイムアウトしました（15秒）')), ms)),
    ]);
    const IMPORT_APPLY_ACTIONS = ['add', 'overwrite', 'update'];
    const executeImport = async () => {
        if (!importPreview || importing) return;
        const clearing = importPreview.rows.filter(r => IMPORT_APPLY_ACTIONS.includes(r.action) && r.clearedFields?.length);
        if (clearing.length) {
            const counts = {};
            clearing.forEach(r => r.clearedFields.forEach(f => { counts[f] = (counts[f] || 0) + 1; }));
            const lines = Object.entries(counts).map(([f, n]) => `・${f}: ${n}件`).join('\n');
            const ok = window.confirm(`空欄で取り込む項目があります。次の項目は、登録済みの値が削除されます。\n\n${lines}\n\nこのまま取り込みますか？`);
            if (!ok) return;
        }
        setImporting(true);
        const isLine = importPreview.kind === 'line';
        let added = 0, updated = 0, skipped = 0;
        const failures = [];
        try {
            for (const r of importPreview.rows) {
                if (!IMPORT_APPLY_ACTIONS.includes(r.action)) { skipped++; continue; }
                try {
                    let res;
                    if (isLine) {
                        res = await withTimeout(updateProjectLineInfo(r.existing.uuid, { phone: r.phone, line_suspended_date: r.line_suspended_date }));
                    } else {
                        const payload = {
                            unit_id: r.unit_id,
                            name: r.name,
                            address: r.address,
                            phone: r.phone,
                            status: r.status,
                            maintenance_month: r.maintenance_month,
                            support_date: r.support_date,
                            line_suspended_date: r.line_suspended_date,
                            master_update_done: r.master_update_done,
                            locker_type: r.locker_type,
                            notes: r.notes,
                            no_onsite: r.no_onsite,
                        };
                        res = (r.action === 'overwrite' && r.existing)
                            ? await withTimeout(updateProject({ original_id: r.existing.id, id: r.unit_id, ...payload }))
                            : await withTimeout(addProject(payload));
                    }
                    if (res?.error) throw res.error;
                    if (r.action === 'add') added++; else updated++;
                } catch (err) {
                    failures.push(`${r.where}（${r.unit_id}）: ${err.message || err}`);
                }
            }
            setImportPreview(null);
            const summary = isLine
                ? `更新: ${updated}件\n  スキップ・変更なし: ${skipped}件`
                : `追加: ${added}件\n  上書: ${updated}件\n  スキップ: ${skipped}件`;
            if (failures.length) {
                const more = failures.length > 10 ? `\n…ほか${failures.length - 10}件` : '';
                alert(`取込を終えましたが、${failures.length}件が保存できませんでした\n  ${summary}\n\n${failures.slice(0, 10).join('\n')}${more}`);
            } else {
                alert(`取込完了\n  ${summary}`);
            }
        } finally {
            await fetchProjects({ silent: true });
            setImporting(false);
        }
    };

    /* ─── Copy to clipboard ── */
    const [copiedId, setCopiedId] = useState(null);
    const copyToClipboard = (text, key) => {
        navigator.clipboard.writeText(text).then(() => {
            setCopiedId(key);
            setTimeout(() => setCopiedId(null), 1500);
        });
    };

    /* ─── Formatters ── */

    const formatMaintenanceMonth = (month) => {
        if (!month) return '---';
        return month.toString().split(',').map(m => `${m.trim()}月`).join(', ');
    };

    /* ─── Handlers ── */
    const handleAddSubmit = (e) => {
        e.preventDefault();
        const isDuplicate = projects.some(p => p.id === newProject.unit_id || p.unit_id === newProject.unit_id);
        if (isDuplicate) {
            alert(`号機ID「${newProject.unit_id}」は既に登録されています。`);
            return;
        }
        addProject(newProject);
        setIsAddModalOpen(false);
        setNewProject(emptyNew);
    };

    const handleEditSubmit = (e) => {
        e.preventDefault();
        if (!editingProject || !editingProject.id) return;
        updateProject(editingProject);
        setIsEditModalOpen(false);
    };

    const openEditModal = (project) => {
        if (!project) return;
        setEditingProject({
            ...project,
            original_id: project.id,
            id: project.id || '',
            name: project.name || '',
            address: project.address || '',
            phone: project.phone || '',
            locker_type: project.locker_type || '',
            maintenance_month: project.maintenance_month || '',
            program_version: project.program_version || '',
            status: project.status || '未対応',
            support_date: project.support_date || '',
            line_suspended_date: project.line_suspended_date || '',
            master_update_done: !!project.master_update_done,
            no_onsite: !!project.no_onsite
        });
        setIsEditModalOpen(true);
    };

    const openDetailModal = (project) => {
        setDetailProject(project);
        setIsDetailModalOpen(true);
    };

    /* 電話休止日変更時：シンプルに保存 */
    const handleLineSuspendedDateChange = (project, rawValue) => {
        const newDate = rawValue ? rawValue.replace(/-/g, '/') : '';
        updateProjectField(project.id, 'line_suspended_date', newDate);
    };

    /* support_date 変更時：将来日付 & 未対応 → 対応予定に自動設定 / クリア時 & 対応予定 → 未対応 */
    const handleSupportDateChange = (project, rawValue) => {
        // 完了済み案件の日付変更時に警告を表示
        if (project.status === '対応済') {
            const ok = window.confirm('対応済みの案件の日付を変更しますか？');
            if (!ok) return;
        }

        // 対応予定の対応日をクリアしようとした場合の確認
        if (!rawValue && project.status === '対応予定') {
            const ok = window.confirm('対応予定の対応日をクリアします。ステータスを「未対応」に戻しますか？\n\nOK: 未対応に戻す\nキャンセル: 操作を中止');
            if (!ok) return;
        }

        const newDate = rawValue.replace(/-/g, '/');
        updateProjectField(project.id, 'support_date', newDate);

        // 日付が設定された場合
        if (rawValue) {
            const selected = new Date(rawValue);
            const today = new Date();
            today.setHours(0, 0, 0, 0);

            // 未来日付かつ（未対応または対応済み）の場合、対応予定に自動設定
            if (selected >= today && (project.status === '未対応' || project.status === '対応済')) {
                updateProjectStatus(project.id, '対応予定');
            }
        } else {
            // 日付がクリアされた場合: 対応予定 → 未対応 に戻す
            if (project.status === '対応予定') {
                updateProjectStatus(project.id, '未対応');
            }
        }
    };

    return (
        <div className="w-full relative pb-20">
            <div className="mesh-bg-v13" />

            {/* ─── Filter Panel (Sticky beneath Global Header) ────────── */}
            <div className="filter-panel-sticky" ref={filterPanelRef}>
                <div className="p-5">
                    <div className="flex flex-wrap items-center gap-4">
                        {/* 検索 */}
                        <div className="flex-[1.5] search-container-v7 min-w-[180px]">
                            <Search size={18} className="text-primary opacity-60 ml-2 mr-4" />
                            <input
                                type="text"
                                placeholder="SEARCH BY NODE ID, NAME, OR ADDRESS..."
                                className="input-v7 uppercase tracking-widest placeholder:opacity-30"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                autoComplete="off" spellCheck="false"
                            />
                            {searchTerm && (
                                <button
                                    onClick={() => setSearchTerm('')} className="btn-clear-v12 mr-2"
                                ><X size={14} /></button>
                            )}
                        </div>

                        {/* Result Count Badge - Refined Design */}
                        <div className="flex items-center gap-3 px-4 py-2 rounded-2xl flex-shrink-0 relative group/match min-w-[170px]">
                            <div className="absolute inset-0 bg-gradient-to-r from-blue-500/5 to-purple-500/5 opacity-0 group-hover/match:opacity-100 transition-opacity duration-700 rounded-2xl" />
                            <div className="flex flex-col items-start leading-none relative z-10">
                                <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
                                    <span className="text-[8px] font-black text-white/30 uppercase tracking-[0.1em] whitespace-nowrap">MATCHED</span>
                                    <div className="w-1 h-1 rounded-full bg-blue-500/30" />
                                    <span className="text-[8px] font-black text-white/30 uppercase tracking-[0.1em] whitespace-nowrap">RESULTS</span>
                                </div>
                                <div className="flex items-baseline gap-1.5 ml-0.5">
                                    <span className="text-[18px] font-black text-blue-400 font-mono tracking-tighter" style={{ textShadow: '0 0 12px rgba(96,165,250,0.3)' }}>{filteredProjects.length}</span>
                                    <span className="text-[10px] font-bold text-white/20 uppercase tracking-widest">Nodes</span>
                                </div>
                            </div>
                        </div>

                        <GlassDropdown labelPrefix="STATUS: " value={statusFilter} onChange={setStatusFilter} options={['すべて', '対応済以外', '未対応', '対応予定', '対応済', 'リスケ']} />
                        <GlassDropdown labelPrefix="MASTER: " value={masterFilter} onChange={setMasterFilter} options={['すべて', '未完了', '完了済み']} />
                        <GlassDropdown labelPrefix="LINE: " value={lineSuspendedFilter} onChange={setLineSuspendedFilter} options={['すべて', '未休止', '休止済', '1ヶ月超過']} />
                        <GlassDropdown labelPrefix="回線: " value={lineFilter} onChange={setLineFilter} options={['すべて', ...LINE_CATEGORIES, 'フルタイム光以外']} />
                        <GlassDropdown labelPrefix="現地対応: " value={onsiteFilter} onChange={setOnsiteFilter} options={['すべて', '現地なしのみ', '現地ありのみ']} />

                        {/* ライセンス数設定（Admin/Manager のみ） */}
                        {!isViewOnly && (
                            <div style={{
                                display: 'flex', alignItems: 'center', gap: '6px',
                                background: licenseRemaining !== null && licenseRemaining <= 10
                                    ? 'rgba(239,68,68,0.08)' : 'rgba(59,130,246,0.06)',
                                border: `1px solid ${licenseRemaining !== null && licenseRemaining <= 10 ? 'rgba(239,68,68,0.25)' : 'rgba(59,130,246,0.15)'}`,
                                borderRadius: '13px', padding: '5px 10px 5px 12px', flexShrink: 0,
                                backdropFilter: 'blur(8px)',
                            }}>
                                <ShieldCheck size={13} style={{ color: licenseRemaining !== null && licenseRemaining <= 10 ? '#f87171' : '#60a5fa', flexShrink: 0 }} />
                                <span style={{ fontSize: '10px', fontWeight: 800, color: 'rgba(255,255,255,0.35)', letterSpacing: '0.1em', textTransform: 'uppercase', whiteSpace: 'nowrap', marginLeft: '2px' }}>LICENSE</span>
                                <button
                                    {...pressMinus}
                                    style={{
                                        width: '24px', height: '24px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)',
                                        background: 'rgba(255,255,255,0.05)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        color: 'rgba(255,255,255,0.5)', transition: 'all 0.15s', flexShrink: 0,
                                        userSelect: 'none', 
                                    }}
                                    onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.1)'; e.currentTarget.style.color = '#fff'; }}
                                    onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = 'rgba(255,255,255,0.5)'; if(pressMinus.onMouseLeave) pressMinus.onMouseLeave(); }}
                                ><Minus size={11} /></button>
                                <span 
                                    onClick={() => {
                                        if (isViewOnly) return;
                                        const newVal = window.prompt('新しいライセンス総数を入力してください', licenseCount);
                                        if (newVal !== null && !isNaN(parseInt(newVal))) {
                                            setLicenseCount(parseInt(newVal));
                                        }
                                    }}
                                    style={{
                                        minWidth: '36px', textAlign: 'center', fontSize: '13px', fontWeight: 900,
                                        fontFamily: 'Outfit, monospace', letterSpacing: '0.05em',
                                        color: licenseRemaining !== null && licenseRemaining <= 10 ? '#f87171' : '#60a5fa',
                                        lineHeight: 1,
                                        userSelect: 'none',
                                        cursor: isViewOnly ? 'default' : 'pointer'
                                    }}
                                    title={isViewOnly ? "" : "クリックして直接編集"}
                                >{licenseCount || 0}</span>
                                <button
                                    {...pressPlus}
                                    style={{
                                        width: '24px', height: '24px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)',
                                        background: 'rgba(255,255,255,0.05)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        color: 'rgba(255,255,255,0.5)', transition: 'all 0.15s', flexShrink: 0,
                                        userSelect: 'none',
                                    }}
                                    onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.1)'; e.currentTarget.style.color = '#fff'; }}
                                    onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = 'rgba(255,255,255,0.5)'; if(pressPlus.onMouseLeave) pressPlus.onMouseLeave(); }}
                                ><Plus size={11} /></button>
                                {licenseCount > 0 && licenseRemaining !== null && (
                                    <span style={{ fontSize: '10px', fontWeight: 700, color: licenseRemaining <= 10 ? '#f87171' : 'rgba(255,255,255,0.35)', whiteSpace: 'nowrap', borderLeft: '1px solid rgba(255,255,255,0.08)', paddingLeft: '8px', marginLeft: '2px' }}>
                                        残{licenseRemaining}
                                    </span>
                                )}
                            </div>
                        )}

                        <MenuButton icon={Download} label="出力" title="表示中の物件を出力" color="16,185,129" items={exportMenuItems} />
                        <input type="file" accept=".csv,.xlsx" ref={importFileRef} style={{ display: 'none' }} onChange={handleImportFile} />
                        <MenuButton icon={Upload} label="取込" title={isViewOnly ? '閲覧のみの権限では取込できません' : 'CSV / Excel を取込'} color="96,165,250" items={importMenuItems} disabled={isViewOnly} />
                        <div className="ml-auto flex items-center gap-4">
                            <button
                                className="btn-add-rich-v10 group flex-shrink-0"
                                onClick={() => !isViewOnly && setIsAddModalOpen(true)}
                                disabled={isViewOnly}
                            >
                                <Plus size={18} />
                                <span>Create Node</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* ─── Table ───────────────────────────────────────────────── */}
            <main className="relative z-10 px-8 mt-8">
                <div className="rounded-2xl border border-white/[0.04]">
                    <div className="glass-panel-v13 px-8 pb-8 pt-4">
                        <div>
                            <table className="w-full text-left border-separate border-spacing-0">
                                <thead className="sticky-table-header">
                                    <tr>
                                        <th className="px-4 py-10 w-16 text-center border-b border-white/[0.12] align-middle" style={{ verticalAlign: 'middle' }}>
                                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                <button
                                                    type="button"
                                                    title={selectedIds.length > 0 ? '全解除' : '全選択'}
                                                    onClick={() => {
                                                        if (selectedIds.length > 0) {
                                                            setSelectedIds([]);
                                                        } else {
                                                            setSelectedIds(pagedProjects.map(p => p.id));
                                                        }
                                                    }}
                                                    style={{
                                                        width: 28, height: 28, borderRadius: 8,
                                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                        border: `1px solid ${selectedIds.length > 0 ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.2)'}`,
                                                        background: selectedIds.length > 0 ? 'rgba(239,68,68,0.12)' : 'rgba(255,255,255,0.05)',
                                                        cursor: 'pointer', transition: 'all 0.2s',
                                                    }}
                                                    onMouseOver={e => { e.currentTarget.style.background = selectedIds.length > 0 ? 'rgba(239,68,68,0.22)' : 'rgba(255,255,255,0.12)'; }}
                                                    onMouseOut={e => { e.currentTarget.style.background = selectedIds.length > 0 ? 'rgba(239,68,68,0.12)' : 'rgba(255,255,255,0.05)'; }}
                                                >
                                                    {selectedIds.length > 0
                                                        ? <X size={14} style={{ color: '#f87171' }} />
                                                        : <Check size={14} style={{ color: 'rgba(255,255,255,0.6)' }} />
                                                    }
                                                </button>
                                            </div>
                                        </th>
                                        <th className="px-4 py-6 w-[80px] border-b border-white/[0.08] cursor-pointer th-label-rich align-middle text-left" style={{ verticalAlign: 'middle', fontSize: '13px' }} onClick={() => handleSort('id')}>
                                            <div className="flex items-center gap-2">号機 <SortIcon columnKey="id" sortConfig={sortConfig} /></div>
                                        </th>
                                        <th className="px-4 py-6 border-b border-white/[0.08] cursor-pointer th-label-rich align-middle text-left" style={{ verticalAlign: 'middle', fontSize: '13px' }} onClick={() => handleSort('name')}>
                                            物件名 <SortIcon columnKey="name" sortConfig={sortConfig} />
                                        </th>
                                        <th className="px-4 py-6 w-[150px] border-b border-white/[0.08] cursor-pointer th-label-rich text-center align-middle" style={{ verticalAlign: 'middle', fontSize: '13px' }} onClick={() => handleSort('phone')}>
                                            電話番号・回線 <SortIcon columnKey="phone" sortConfig={sortConfig} />
                                        </th>
                                        <th className="px-4 py-6 w-[130px] border-b border-white/[0.08] cursor-pointer th-label-rich text-center align-middle" style={{ verticalAlign: 'middle', fontSize: '13px' }} onClick={() => handleSort('maintenance_month')}>
                                            メンテ月 <SortIcon columnKey="maintenance_month" sortConfig={sortConfig} />
                                        </th>
                                        <th className="px-4 py-6 w-[150px] border-b border-white/[0.08] cursor-pointer th-label-rich text-center align-middle" style={{ verticalAlign: 'middle', fontSize: '13px' }} onClick={() => handleSort('status')}>
                                            ステータス <SortIcon columnKey="status" sortConfig={sortConfig} />
                                        </th>
                                        <th className="px-4 py-6 w-[160px] border-b border-white/[0.08] cursor-pointer th-label-rich text-center align-middle" style={{ verticalAlign: 'middle', fontSize: '13px' }} onClick={() => handleSort('support_date')}>
                                            対応日 <SortIcon columnKey="support_date" sortConfig={sortConfig} />
                                        </th>
                                        <th className="px-4 py-6 w-[100px] border-b border-white/[0.08] cursor-pointer th-label-rich text-center align-middle" style={{ verticalAlign: 'middle', fontSize: '13px' }} onClick={() => handleSort('no_onsite')}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1.4 }}>
                                                <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                    現地対応
                                                    <span style={{ position: 'absolute', left: '100%', marginLeft: '4px', display: 'inline-flex', alignItems: 'center' }}>
                                                        <SortIcon columnKey="no_onsite" sortConfig={sortConfig} />
                                                    </span>
                                                </span>
                                            </div>
                                        </th>
                                        <th className="px-4 py-6 w-[100px] border-b border-white/[0.08] th-label-rich text-center align-middle" style={{ verticalAlign: 'middle', fontSize: '13px' }}>
                                            マスタ更新
                                        </th>
                                        <th className="px-4 py-6 w-[160px] border-b border-white/[0.08] cursor-pointer th-label-rich text-center align-middle" style={{ verticalAlign: 'middle', fontSize: '13px' }} onClick={() => handleSort('line_suspended_date')}>
                                            電話休止日 <SortIcon columnKey="line_suspended_date" sortConfig={sortConfig} />
                                        </th>
                                        <th className="px-4 py-8 border-b border-white/[0.08] align-middle" style={{ verticalAlign: 'middle' }} />
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/[0.01]">
                                    {pagedProjects.map((project) => (
                                        <ProjectRow
                                            key={project.id}
                                            project={project}
                                            isSelected={selectedIds.includes(project.id)}
                                            toggleSelection={toggleSelection}
                                            updateProjectStatus={updateProjectStatus}
                                            handleSupportDateChange={handleSupportDateChange}
                                            handleLineSuspendedDateChange={handleLineSuspendedDateChange}
                                            toggleMasterUpdate={toggleMasterUpdate}
                                            toggleNoOnsite={toggleNoOnsite}
                                            openEditModal={openEditModal}
                                            openDetailModal={openDetailModal}
                                            copyToClipboard={copyToClipboard}
                                            copiedId={copiedId}
                                            isViewOnly={isViewOnly}
                                            canInlineEdit={canInlineEdit}
                                        />
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </main>
            {/* ─── Bulk Action Floating Bar (fixed bottom) ──────────── */}
            {createPortal(
                <AnimatePresence>
                    {selectedIds.length > 0 && (
                        <motion.div
                            initial={{ opacity: 0, y: 40 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 40 }}
                            transition={{ type: 'spring', stiffness: 340, damping: 28 }}
                            style={{
                                position: 'fixed',
                                bottom: '28px',
                                left: '50%',
                                transform: 'translateX(-50%)',
                                zIndex: 9999,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                padding: '12px 18px',
                                borderRadius: '20px',
                                background: 'rgba(15,23,42,0.92)',
                                border: '1px solid rgba(139,92,246,0.35)',
                                boxShadow: '0 8px 40px rgba(0,0,0,0.6), 0 0 0 1px rgba(139,92,246,0.15)',
                                backdropFilter: 'blur(20px)',
                                flexWrap: 'nowrap',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            <span style={{ fontSize: '13px', fontWeight: 700, color: 'rgba(255,255,255,0.5)', marginRight: '4px' }}>
                                {selectedIds.length}件選択中
                            </span>
                            <div style={{ width: '1px', height: '20px', background: 'rgba(255,255,255,0.1)' }} />
                            {bulkClearChoice ? (
                                <>
                                    <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 700 }}>未対応に変更 — 対応日をどうしますか？</span>
                                    {[
                                        { label: '対応日も空白にする', clear: true,  rgb: '245,158,11', color: '#f59e0b' },
                                        { label: '対応日は残す',       clear: false, rgb: '148,163,184', color: '#94a3b8' },
                                    ].map(opt => (
                                        <button key={opt.label} onClick={() => {
                                            selectedIds.forEach(id => {
                                                updateProjectStatus(id, '未対応');
                                                if (opt.clear) updateProjectField(id, 'support_date', '');
                                            });
                                            setBulkClearChoice(false);
                                            setSelectedIds([]);
                                        }} style={{
                                            padding: '7px 14px', borderRadius: '13px',
                                            background: `rgba(${opt.rgb},0.13)`,
                                            border: `1px solid rgba(${opt.rgb},0.35)`, color: opt.color,
                                            fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                                            letterSpacing: '0.02em', transition: 'all 0.15s',
                                        }}
                                        onMouseOver={e => { e.currentTarget.style.background = `rgba(${opt.rgb},0.25)`; }}
                                        onMouseOut={e => { e.currentTarget.style.background = `rgba(${opt.rgb},0.13)`; }}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                    <button onClick={() => setBulkClearChoice(false)} style={{
                                        padding: '7px 14px', borderRadius: '13px',
                                        background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)',
                                        color: 'rgba(255,255,255,0.6)', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                                        transition: 'all 0.15s',
                                    }}
                                    onMouseOver={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.12)'; }}
                                    onMouseOut={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; }}
                                    >
                                        キャンセル
                                    </button>
                                </>
                            ) : (
                                <>
                            <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.35)', fontWeight: 600 }}>ステータス一括変更：</span>
                            {['対応済', '対応予定', '未対応', 'リスケ'].map(status => {
                                const colors = { '対応済': '#10b981', '対応予定': '#f59e0b', '未対応': '#94a3b8', 'リスケ': '#ef4444' };
                                const rgbs = { '対応済': '16,185,129', '対応予定': '245,158,11', '未対応': '148,163,184', 'リスケ': '239,68,68' };
                                const c = colors[status];
                                const rgb = rgbs[status];
                                return (
                                    <button key={status} onClick={() => {
                                        if (status === '未対応') { setBulkClearChoice(true); return; }
                                        selectedIds.forEach(id => updateProjectStatus(id, status));
                                        setSelectedIds([]);
                                    }} style={{
                                        padding: '7px 14px', borderRadius: '13px',
                                        background: `rgba(${rgb},0.13)`,
                                        border: `1px solid rgba(${rgb},0.35)`, color: c,
                                        fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                                        letterSpacing: '0.02em', transition: 'all 0.15s',
                                    }}
                                    onMouseOver={e => { e.currentTarget.style.background = `rgba(${rgb},0.25)`; }}
                                    onMouseOut={e => { e.currentTarget.style.background = `rgba(${rgb},0.13)`; }}
                                    >
                                        {status}
                                    </button>
                                );
                            })}
                                </>
                            )}
                            <div style={{ width: '1px', height: '20px', background: 'rgba(255,255,255,0.1)' }} />
                            <button onClick={() => { setBulkClearChoice(false); setSelectedIds([]); }} style={{
                                padding: '7px 14px', borderRadius: '13px',
                                background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)',
                                color: '#f87171', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                                display: 'flex', alignItems: 'center', gap: '5px', transition: 'all 0.15s',
                            }}
                            onMouseOver={e => { e.currentTarget.style.background = 'rgba(239,68,68,0.18)'; }}
                            onMouseOut={e => { e.currentTarget.style.background = 'rgba(239,68,68,0.08)'; }}
                            >
                                <X size={13} />
                                <span>解除</span>
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>,
                document.body
            )}
            {/* ─── Pagination ──────────────────────────────────────── */}
            {(totalPages > 1 || isShowingAll || filteredProjects.length > PAGE_SIZE) && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '20px 0', borderTop: '1px solid rgba(255,255,255,0.03)', marginTop: '10px' }}>
                    {!isShowingAll && totalPages > 1 && (
                        <>
                            <button
                                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                disabled={currentPage === 1}
                                style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '7px 14px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.04)', color: currentPage === 1 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.7)', cursor: currentPage === 1 ? 'not-allowed' : 'pointer', fontSize: '12px', fontWeight: 700, transition: 'all 0.15s' }}
                            ><ChevronLeft size={14} /></button>

                            {Array.from({ length: Math.min(totalPages, 9) }, (_, i) => {
                                const page = totalPages <= 9 ? i + 1 : (
                                    currentPage <= 5 ? i + 1 :
                                    currentPage >= totalPages - 4 ? totalPages - 8 + i :
                                    currentPage - 4 + i
                                );
                                return (
                                    <button key={page} onClick={() => setCurrentPage(page)}
                                        style={{ minWidth: '34px', height: '34px', borderRadius: '10px', border: page === currentPage ? '1px solid rgba(99,102,241,0.6)' : '1px solid rgba(255,255,255,0.07)', background: page === currentPage ? 'rgba(99,102,241,0.18)' : 'rgba(255,255,255,0.03)', color: page === currentPage ? '#a5b4fc' : 'rgba(255,255,255,0.45)', cursor: 'pointer', fontSize: '12px', fontWeight: page === currentPage ? 900 : 600, transition: 'all 0.15s' }}
                                    >{page}</button>
                                );
                            })}

                            <button
                                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                disabled={currentPage === totalPages}
                                style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '7px 14px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.04)', color: currentPage === totalPages ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.7)', cursor: currentPage === totalPages ? 'not-allowed' : 'pointer', fontSize: '12px', fontWeight: 700, transition: 'all 0.15s' }}
                            ><ChevronRight size={14} /></button>
                        </>
                    )}

                    <button
                        onClick={() => setIsShowingAll(!isShowingAll)}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px',
                            padding: '7px 16px', borderRadius: '10px',
                            border: isShowingAll ? '1px solid rgba(96, 165, 250, 0.4)' : '1px solid rgba(255,255,255,0.1)',
                            background: isShowingAll ? 'rgba(96, 165, 250, 0.1)' : 'rgba(255,255,255,0.04)',
                            color: isShowingAll ? '#60a5fa' : 'rgba(255,255,255,0.6)',
                            cursor: 'pointer', fontSize: '10px', fontWeight: 900,
                            letterSpacing: '0.05em', textTransform: 'uppercase',
                            transition: 'all 0.2s', marginLeft: '13px'
                        }}
                        className="hover:scale-105 active:scale-95"
                    >
                        {isShowingAll ? 'Paginated View' : 'Show All Projects'}
                    </button>

                    <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.25)', marginLeft: '16px', fontWeight: 600, letterSpacing: '0.025em' }}>
                        {isShowingAll 
                            ? `Showing all ${filteredProjects.length} items`
                            : `${(currentPage - 1) * PAGE_SIZE + 1}–${Math.min(currentPage * PAGE_SIZE, filteredProjects.length)} / ${filteredProjects.length} 件`
                        }
                    </span>
                </div>
            )}

            {/* ─── Create Node Modal ───────────────────────────────────── */}
            {createPortal(
            <AnimatePresence>
                {isAddModalOpen && (
                    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6">
                        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                            className="absolute inset-0 bg-black/90 backdrop-blur-xl" onClick={() => setIsAddModalOpen(false)} />
                        <motion.div initial={{ scale: 0.92, opacity: 0, y: 24 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.92, opacity: 0, y: 24 }}
                            transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
                            className="glass-panel w-full max-w-2xl relative z-[1001]" style={{ padding: '2.5rem' }}>

                            {/* Header */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem' }}>
                                <div>
                                    <h2 style={{ fontSize: '28px', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em' }}>
                                        INITIALIZE <span style={{ color: '#3b82f6' }}>NODE</span>
                                    </h2>
                                    <p style={{ fontSize: '10px', color: 'rgba(255,255,255,0.25)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.18em', marginTop: '6px' }}>
                                        新規案件の登録
                                    </p>
                                </div>
                                <button className="icon-btn hover:bg-white/10" onClick={() => setIsAddModalOpen(false)}><X size={18} /></button>
                            </div>

                            <form onSubmit={handleAddSubmit}>
                                {/* 必須フィールド */}
                                <div style={{ marginBottom: '1.5rem' }}>
                                    <div style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(59,130,246,0.6)', textTransform: 'uppercase', letterSpacing: '0.18em', marginBottom: '16px', borderBottom: '1px solid rgba(59,130,246,0.15)', paddingBottom: '8px' }}>
                                        Required Fields
                                    </div>
                                    <div className="grid grid-cols-2 gap-5">
                                        <Field label="号機 (Node ID)" required>
                                            <input
                                                type="text" required placeholder="例: 1234"
                                                style={inputStyle}
                                                value={newProject.unit_id}
                                                onChange={e => setNewProject({ ...newProject, unit_id: e.target.value })}
                                            />
                                        </Field>
                                        <Field label="物件名" required>
                                            <input
                                                type="text" required placeholder="例: ○○マンション"
                                                style={inputStyle}
                                                value={newProject.name}
                                                onChange={e => setNewProject({ ...newProject, name: e.target.value })}
                                            />
                                        </Field>
                                        <Field label="電話番号" required>
                                            <input
                                                type="text" required placeholder="例: 03-0000-0000"
                                                style={inputStyle}
                                                value={newProject.phone}
                                                onChange={e => setNewProject({ ...newProject, phone: e.target.value })}
                                            />
                                        </Field>
                                        <Field label="タイプ" required>
                                            <input
                                                type="text" required placeholder="例: Ethernet / H95"
                                                style={inputStyle}
                                                value={newProject.locker_type}
                                                onChange={e => setNewProject({ ...newProject, locker_type: e.target.value })}
                                            />
                                        </Field>
                                        <Field label="メンテ月" required>
                                            <input
                                                type="text" required placeholder="例: 3 または 3,9"
                                                style={inputStyle}
                                                value={newProject.maintenance_month}
                                                onChange={e => setNewProject({ ...newProject, maintenance_month: e.target.value })}
                                            />
                                        </Field>
                                        <Field label="住所">
                                            <input
                                                type="text" placeholder="例: 東京都〇〇区..."
                                                style={inputStyle}
                                                value={newProject.address || ''}
                                                onChange={e => setNewProject({ ...newProject, address: e.target.value })}
                                            />
                                        </Field>
                                    </div>
                                </div>

                                {/* 任意フィールド */}
                                <div style={{ marginBottom: '2rem' }}>
                                    <div style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.2)', textTransform: 'uppercase', letterSpacing: '0.18em', marginBottom: '16px', borderBottom: '1px solid rgba(255,255,255,0.06)', paddingBottom: '8px' }}>
                                        Optional Fields
                                    </div>
                                    <div className="grid grid-cols-3 gap-5">
                                        <Field label="ステータス">
                                            <GlassDropdown
                                                useStatusColor
                                                value={newProject.status}
                                                options={STATUS_OPTIONS}
                                                onChange={status => setNewProject({ ...newProject, status })}
                                                triggerStyle={{ ...inputStyle, height: 'auto' }}
                                            />
                                        </Field>
                                        <Field label="対応予定日">
                                            <input
                                                type="date"
                                                style={{ ...inputStyle, colorScheme: 'dark' }}
                                                value={newProject.support_date}
                                                onChange={e => setNewProject({ ...newProject, support_date: e.target.value })}
                                            />
                                        </Field>
                                        <Field label="マスタ更新">
                                            <div style={{ display: 'flex', alignItems: 'center', height: '45px', gap: '13px' }}>
                                                <input
                                                    type="checkbox"
                                                    className="checkbox-v5"
                                                    checked={newProject.master_update_done}
                                                    onChange={e => setNewProject({ ...newProject, master_update_done: e.target.checked })}
                                                />
                                                <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', fontWeight: 500, fontFamily: 'Outfit, sans-serif' }}>
                                                    {newProject.master_update_done ? '完了' : '未完了'}
                                                </span>
                                            </div>
                                        </Field>
                                        <Field label="現地対応">
                                            <div style={{ display: 'flex', alignItems: 'center', height: '45px', gap: '13px' }}>
                                                <input
                                                    type="checkbox"
                                                    className="checkbox-v5"
                                                    checked={!!newProject.no_onsite}
                                                    onChange={e => setNewProject({ ...newProject, no_onsite: e.target.checked })}
                                                />
                                                <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', fontWeight: 500, fontFamily: 'Outfit, sans-serif' }}>
                                                    {newProject.no_onsite ? '現地なしでOK' : '現地対応あり'}
                                                </span>
                                            </div>
                                        </Field>
                                        <Field label="電話休止日">
                                            <input
                                                type="date"
                                                style={{ ...inputStyle, colorScheme: 'dark' }}
                                                value={newProject.line_suspended_date}
                                                onChange={e => setNewProject({ ...newProject, line_suspended_date: e.target.value })}
                                            />
                                        </Field>
                                    </div>
                                </div>

                                <button type="submit" className="btn-add-rich-v10 w-full justify-center py-4">
                                    EXECUTE INITIALIZATION
                                </button>
                            </form>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
            , document.body)}

            {/* ─── Edit Modal (NODE CONFIG) ─────────────────────────────── */}
            {createPortal(
            <AnimatePresence>
                {isEditModalOpen && editingProject && (() => {
                    const ep = editingProject;
                    const safeId = ep?.id ?? '';
                    const safeName = ep?.name ?? '';
                    const safePhone = ep?.phone ?? '';
                    const safeAddress = ep?.address ?? '';
                    const safeLockerType = ep?.locker_type ?? '';
                    const safeStatus = ep?.status ?? '未対応';
                    const safeSupportDate = ep?.support_date ? String(ep.support_date).replace(/\//g, '-') : '';
                    const safeLineSuspendedDate = ep?.line_suspended_date ? String(ep.line_suspended_date).replace(/\//g, '-') : '';
                    const safeProgramVersion = ep?.program_version ?? '';
                    const safeMaintenanceMonth = ep?.maintenance_month ?? '';

                    return (
                        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6">
                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                                className="absolute inset-0 bg-black/90 backdrop-blur-xl" onClick={() => setIsEditModalOpen(false)} />
                            <motion.div initial={{ scale: 0.92, opacity: 0, y: 24 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.92, opacity: 0, y: 24 }}
                                transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
                                className="glass-panel w-full max-w-2xl relative z-[1001]" style={{ padding: '2.5rem', maxHeight: '90vh', overflowY: 'auto' }}>

                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem' }}>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                                            <Settings2 size={18} style={{ color: '#3b82f6', opacity: 0.7 }} />
                                            <h2 style={{ fontSize: '28px', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em' }}>
                                                NODE <span style={{ color: '#3b82f6' }}>CONFIG</span>
                                            </h2>
                                        </div>
                                        <p style={{ fontSize: '10px', color: 'rgba(255,255,255,0.2)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.18em' }}>
                                            案件設定の編集
                                        </p>
                                    </div>
                                    <button className="icon-btn hover:bg-white/10" onClick={() => setIsEditModalOpen(false)}><X size={18} /></button>
                                </div>

                                <form onSubmit={handleEditSubmit}>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                                        <div className="grid grid-cols-2 gap-5">
                                            <Field label="号機 (Node ID)" required>
                                                <input
                                                    type="text" required
                                                    style={inputStyle}
                                                    value={safeId}
                                                    onChange={e => setEditingProject({ ...ep, id: e.target.value })}
                                                />
                                            </Field>
                                            <Field label="物件名" required>
                                                <input
                                                    type="text" required
                                                    style={inputStyle}
                                                    value={safeName}
                                                    onChange={e => setEditingProject({ ...ep, name: e.target.value })}
                                                />
                                            </Field>
                                        </div>

                                        <div className="grid grid-cols-2 gap-5">
                                            <Field label="電話番号">
                                                <input
                                                    type="text"
                                                    style={inputStyle}
                                                    value={safePhone}
                                                    onChange={e => setEditingProject({ ...ep, phone: e.target.value })}
                                                />
                                            </Field>
                                            <Field label="回線">
                                                <GlassDropdown
                                                    value={lineCategoryOf(ep)}
                                                    options={LINE_CATEGORY_CHOICES}
                                                    triggerStyle={{ ...inputStyle, height: 'auto' }}
                                                    onChange={category => {
                                                        const base = projects.find(p => p.id === ep.original_id) || ep;
                                                        setEditingProject({ ...ep, ...lineFieldsFor(category, base) });
                                                    }}
                                                />
                                            </Field>
                                        </div>

                                        <Field label="住所">
                                            <input
                                                type="text"
                                                style={inputStyle}
                                                value={safeAddress}
                                                onChange={e => setEditingProject({ ...ep, address: e.target.value })}
                                            />
                                        </Field>

                                        <div className="grid grid-cols-3 gap-5">
                                            <Field label="タイプ">
                                                <input
                                                    type="text"
                                                    style={inputStyle}
                                                    value={safeLockerType}
                                                    onChange={e => setEditingProject({ ...ep, locker_type: e.target.value })}
                                                />
                                            </Field>
                                            <Field label="メンテ月">
                                                <input
                                                    type="text" placeholder="例: 3 または 3,9"
                                                    style={inputStyle}
                                                    value={safeMaintenanceMonth}
                                                    onChange={e => setEditingProject({ ...ep, maintenance_month: e.target.value })}
                                                />
                                            </Field>
                                            <Field label="バージョン">
                                                <input
                                                    type="text"
                                                    style={inputStyle}
                                                    value={safeProgramVersion}
                                                    onChange={e => setEditingProject({ ...ep, program_version: e.target.value })}
                                                />
                                            </Field>
                                        </div>

                                        <div className="grid grid-cols-2 gap-5">
                                            <Field label="ステータス">
                                                <GlassDropdown
                                                    useStatusColor
                                                    value={safeStatus}
                                                    options={STATUS_OPTIONS}
                                                    onChange={status => setEditingProject({ ...ep, status })}
                                                    triggerStyle={{ ...inputStyle, height: 'auto' }}
                                                />
                                            </Field>
                                            <Field label="対応予定日">
                                                <input
                                                    type="date"
                                                    style={{ ...inputStyle, colorScheme: 'dark' }}
                                                    value={safeSupportDate}
                                                    onChange={e => setEditingProject({ ...ep, support_date: e.target.value.replace(/-/g, '/') })}
                                                />
                                            </Field>
                                        </div>

                                        <div className="grid grid-cols-2 gap-5">
                                            <Field label="電話休止日">
                                                <input
                                                    type="date"
                                                    style={{ ...inputStyle, colorScheme: 'dark' }}
                                                    value={safeLineSuspendedDate}
                                                    onChange={e => setEditingProject({ ...ep, line_suspended_date: e.target.value.replace(/-/g, '/') })}
                                                />
                                            </Field>
                                            <Field label="現地対応">
                                                <div style={{ display: 'flex', alignItems: 'center', height: '45px', gap: '13px' }}>
                                                    <input
                                                        type="checkbox"
                                                        className="checkbox-v5"
                                                        checked={!!ep.no_onsite}
                                                        onChange={e => setEditingProject({ ...ep, no_onsite: e.target.checked })}
                                                    />
                                                    <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)', fontWeight: 500, fontFamily: 'Outfit, sans-serif' }}>
                                                        {ep.no_onsite ? '現地なしでOK' : '現地対応あり'}
                                                    </span>
                                                </div>
                                            </Field>
                                        </div>

                                        <Field label="備考">
                                            <textarea
                                                rows={4}
                                                placeholder="取込の履歴や連絡事項など"
                                                style={{ ...inputStyle, lineHeight: 1.5, resize: 'vertical', minHeight: '96px' }}
                                                value={ep?.notes ?? ''}
                                                onChange={e => setEditingProject({ ...ep, notes: e.target.value })}
                                            />
                                        </Field>

                                        <div style={{ display: 'flex', gap: '13px' }}>
                                            <button type="submit" style={{
                                                flex: 1, padding: '13px',
                                                background: 'linear-gradient(135deg, rgba(59,130,246,0.25), rgba(99,102,241,0.2))',
                                                border: '1px solid rgba(59,130,246,0.35)',
                                                borderRadius: '13px', color: '#fff', fontWeight: 900,
                                                fontSize: '13px', letterSpacing: '0.18em', textTransform: 'uppercase',
                                                cursor: 'pointer', transition: 'all 0.2s',
                                            }}>
                                                COMMIT CONFIGURATION
                                            </button>
                                            {!isEditor && !isViewOnly && <button type="button" onClick={() => {
                                                if (window.confirm('削除しますか？この操作は元に戻せません')) {
                                                    deleteProject(ep.id);
                                                    setIsEditModalOpen(false);
                                                }
                                            }} style={{
                                                padding: '14px 18px',
                                                background: 'rgba(239,68,68,0.1)',
                                                border: '1px solid rgba(239,68,68,0.3)',
                                                borderRadius: '13px', color: '#f87171', fontWeight: 900,
                                                fontSize: '13px', cursor: 'pointer', transition: 'all 0.2s',
                                                display: 'flex', alignItems: 'center', gap: '6px',
                                            }}>
                                                <Trash2 size={14} />
                                                DELETE
                                            </button>}
                                        </div>
                                    </div>
                                </form>
                            </motion.div>
                        </div>
                    );
                })()}
            </AnimatePresence>
            , document.body)}

            {/* ─── Detail Modal (Read-Only) ─────────────────────────────── */}
            {createPortal(
            <AnimatePresence>
                {isDetailModalOpen && detailProject && (() => {
                    const dp = detailProject;
                    const sc = STATUS_COLORS[dp.status] || STATUS_COLORS['未対応'];
                    return (
                        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6">
                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                                className="absolute inset-0 bg-black/85 backdrop-blur-xl" onClick={() => setIsDetailModalOpen(false)} />
                            <motion.div
                                initial={{ scale: 0.93, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }}
                                exit={{ scale: 0.93, opacity: 0, y: 20 }}
                                transition={{ duration: 0.26, ease: [0.23, 1, 0.32, 1] }}
                                className="glass-panel w-full max-w-lg relative z-[1001]" style={{ padding: '2.5rem', maxHeight: '90vh', overflowY: 'auto' }}
                            >
                                <button className="absolute top-6 right-6 icon-btn hover:bg-white/10" onClick={() => setIsDetailModalOpen(false)}>
                                    <X size={18} />
                                </button>

                                <div style={{ marginBottom: '2rem' }}>
                                    <h2 style={{ fontSize: '26px', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em', lineHeight: 1.1 }}>
                                        PROJECT <span style={{ color: sc.text }}>DETAIL</span>
                                    </h2>
                                    <div style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        marginTop: '13px', padding: '4px 12px', borderRadius: '8px',
                                        background: sc.bg, border: `1px solid ${sc.border}`,
                                    }}>
                                        <div style={{ width: 6, height: 6, borderRadius: '50%', background: sc.text, boxShadow: `0 0 6px ${sc.text}` }} />
                                        <span style={{ fontSize: '12px', fontWeight: 800, color: sc.text, textTransform: 'uppercase', letterSpacing: '0.12em' }}>{dp.status}</span>
                                    </div>
                                </div>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                                        <div>
                                            <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.16em' }}>号機 / ID</label>
                                            <p style={{ fontSize: '13px', fontWeight: 900, color: '#60a5fa', fontFamily: 'Outfit, monospace', marginTop: '6px' }}>{dp.id}</p>
                                        </div>
                                        <div>
                                            <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.16em' }}>物件名</label>
                                            <p style={{ fontSize: '12px', fontWeight: 800, color: '#fff', marginTop: '6px', lineHeight: 1.3 }}>{dp.name}</p>
                                        </div>
                                    </div>

                                    <div style={{ padding: '14px 16px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '13px' }}>
                                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                                            <MapPin size={15} style={{ color: 'rgba(255,255,255,0.25)', marginTop: '2px', flexShrink: 0 }} />
                                            <div>
                                                <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.16em' }}>住所</label>
                                                <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.65)', marginTop: '4px', fontWeight: 600, lineHeight: 1.5 }}>
                                                    {dp.address || '住所未登録'}
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '13px' }}>
                                        <div style={{ padding: '12px 14px', background: 'rgba(0,242,255,0.04)', border: '1px solid rgba(0,242,255,0.12)', borderRadius: '13px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <Hash size={13} style={{ color: 'rgba(0,242,255,0.5)', flexShrink: 0 }} />
                                                <div>
                                                    <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.25)', textTransform: 'uppercase', letterSpacing: '0.14em' }}>電話番号</label>
                                                    <p style={{ fontSize: '13px', fontWeight: 800, fontFamily: 'Outfit, monospace', color: 'rgba(0,242,255,0.7)', marginTop: '3px' }}>{dp.phone || '---'}</p>
                                                </div>
                                            </div>
                                        </div>
                                        <div style={{ padding: '12px 14px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '13px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <Cpu size={13} style={{ color: 'rgba(255,255,255,0.25)', flexShrink: 0 }} />
                                                <div>
                                                    <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.25)', textTransform: 'uppercase', letterSpacing: '0.14em' }}>タイプ</label>
                                                    <p style={{ fontSize: '13px', fontWeight: 700, color: 'rgba(255,255,255,0.6)', marginTop: '3px' }}>{dp.locker_type || '---'}</p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                                        <div>
                                            <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.16em' }}>対応予定日</label>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                                                <CalendarDays size={13} style={{ color: sc.text, opacity: 0.7 }} />
                                                <p style={{ fontSize: '12px', fontWeight: 800, fontFamily: 'Outfit, monospace', color: sc.text }}>{dp.support_date || '未設定'}</p>
                                            </div>
                                        </div>
                                        <div>
                                            <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.16em' }}>メンテ月</label>
                                            <p style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(255,255,255,0.6)', marginTop: '6px' }}>{formatMaintenanceMonth(dp.maintenance_month)}</p>
                                        </div>
                                        <div>
                                            <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.16em' }}>電話休止日</label>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                                                <PhoneOff size={13} style={{ color: dp.line_suspended_date ? '#f472b6' : 'rgba(255,255,255,0.25)' }} />
                                                <p style={{ fontSize: '12px', fontWeight: 800, fontFamily: 'Outfit, monospace', color: dp.line_suspended_date ? '#f472b6' : 'rgba(255,255,255,0.4)' }}>{dp.line_suspended_date || '未休止'}</p>
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ padding: '14px 16px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '13px' }}>
                                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                                            <FileText size={15} style={{ color: 'rgba(255,255,255,0.25)', marginTop: '2px', flexShrink: 0 }} />
                                            <div style={{ minWidth: 0, flex: 1 }}>
                                                <label style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.16em' }}>備考</label>
                                                <p style={{
                                                    fontSize: '12px', fontWeight: 600, marginTop: '4px', lineHeight: 1.6,
                                                    color: dp.notes ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.3)',
                                                    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '160px', overflowY: 'auto',
                                                }}>
                                                    {dp.notes || 'なし'}
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{
                                        padding: '12px 16px', borderRadius: '13px',
                                        background: dp.master_update_done ? 'rgba(168, 85, 247, 0.08)' : 'rgba(255,255,255,0.02)',
                                        border: `1px solid ${dp.master_update_done ? 'rgba(168, 85, 247, 0.8)' : 'rgba(255,255,255,0.06)'}`,
                                        display: 'flex', alignItems: 'center', gap: '10px',
                                        filter: dp.master_update_done ? 'drop-shadow(0 0 4px rgba(168, 85, 247, 0.5))' : 'none',
                                        boxShadow: dp.master_update_done ? 'inset 0 0 8px rgba(168, 85, 247, 0.2)' : 'none'
                                    }}>
                                        <FileCheck
                                            size={15}
                                            style={{
                                                color: dp.master_update_done ? '#c084fc' : 'rgba(255,255,255,0.2)',
                                                flexShrink: 0,
                                                filter: dp.master_update_done
                                                    ? 'drop-shadow(0 0 2px rgba(192, 132, 252, 0.95)) drop-shadow(0 0 6px rgba(168, 85, 247, 0.4))'
                                                    : 'none'
                                            }}
                                        />
                                        <span style={{ fontSize: '13px', fontWeight: 700, color: dp.master_update_done ? '#a855f7' : 'rgba(255,255,255,0.3)' }}>
                                            マスタ更新: {dp.master_update_done ? 'OK (COMPLETED)' : '未完了'}
                                        </span>
                                    </div>

                                    <div style={{
                                        padding: '12px 16px', borderRadius: '13px',
                                        background: dp.no_onsite ? 'rgba(245, 158, 11, 0.08)' : 'rgba(255,255,255,0.02)',
                                        border: '1px solid ' + (dp.no_onsite ? 'rgba(245, 158, 11, 0.8)' : 'rgba(255,255,255,0.06)'),
                                        display: 'flex', alignItems: 'center', gap: '10px',
                                        filter: dp.no_onsite ? 'drop-shadow(0 0 4px rgba(245, 158, 11, 0.5))' : 'none',
                                        boxShadow: dp.no_onsite ? 'inset 0 0 8px rgba(245, 158, 11, 0.2)' : 'none'
                                    }}>
                                        <MapPinOff
                                            size={15}
                                            style={{
                                                color: dp.no_onsite ? '#fbbf24' : 'rgba(255,255,255,0.2)',
                                                flexShrink: 0,
                                                filter: dp.no_onsite
                                                    ? 'drop-shadow(0 0 2px rgba(251, 191, 36, 0.95)) drop-shadow(0 0 6px rgba(245, 158, 11, 0.4))'
                                                    : 'none'
                                            }}
                                        />
                                        <span style={{ fontSize: '13px', fontWeight: 700, color: dp.no_onsite ? '#f59e0b' : 'rgba(255,255,255,0.3)' }}>
                                            現地対応: {dp.no_onsite ? 'なしでOK' : 'あり'}
                                        </span>
                                    </div>

                                    <button className="premium-btn-primary w-full" style={{ marginTop: '4px' }} onClick={() => setIsDetailModalOpen(false)}>
                                        CLOSE DETAILS
                                    </button>
                                </div>
                            </motion.div>
                        </div>
                    );
                })()}
            </AnimatePresence>
            , document.body)}

            {/* ─── CSV Import Preview Modal ─────────────────────────────── */}
            {createPortal(
            <AnimatePresence>
                {importPreview?.kind === 'line' ? (
                    <LineImportPreview
                        key="line-preview"
                        preview={importPreview}
                        importing={importing}
                        onClose={() => setImportPreview(null)}
                        onSetAction={setImportRowAction}
                        onSetAll={(action) => setImportPreview(prev => prev && ({ ...prev, rows: prev.rows.map(r => ['update', 'skip'].includes(r.action) ? { ...r, action } : r) }))}
                        onExecute={executeImport}
                    />
                ) : importPreview && (() => {
                    const rows = importPreview.rows;
                    const errorCount = rows.filter(r => r.action === 'error').length;
                    const dupCount = rows.filter(r => r.isDuplicate && r.action !== 'error').length;
                    const newCount = rows.filter(r => !r.isDuplicate && r.action !== 'error').length;
                    const overwriteCount = rows.filter(r => r.isDuplicate && r.action === 'overwrite').length;
                    const skipCount = rows.filter(r => r.action === 'skip').length;
                    const applyCount = rows.length - skipCount - errorCount;
                    return (
                        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6">
                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                                className="absolute inset-0 bg-black/90 backdrop-blur-xl"
                                onClick={() => !importing && setImportPreview(null)} />
                            <motion.div initial={{ scale: 0.92, opacity: 0, y: 24 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.92, opacity: 0, y: 24 }}
                                transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
                                className="glass-panel w-full max-w-5xl relative z-[1001]"
                                style={{ padding: '2rem', display: 'flex', flexDirection: 'column', maxHeight: '85vh' }}>

                                {/* Header */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem' }}>
                                    <div>
                                        <h2 style={{ fontSize: '24px', fontWeight: 900, color: '#fff', letterSpacing: '-0.02em' }}>
                                            全項目 取込 <span style={{ color: '#3b82f6' }}>プレビュー</span>
                                        </h2>
                                        <p style={{ fontSize: '10px', color: 'rgba(255,255,255,0.35)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.18em', marginTop: '6px' }}>
                                            {importPreview.fileName}（{importPreview.format}）— 内容を確認してから取込してください
                                        </p>
                                    </div>
                                    <button className="icon-btn hover:bg-white/10" onClick={() => !importing && setImportPreview(null)} disabled={importing}><X size={18} /></button>
                                </div>

                                {/* Summary chips */}
                                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '1rem' }}>
                                    <div style={{ padding: '8px 14px', borderRadius: '10px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', fontSize: '12px', fontWeight: 700, color: 'rgba(255,255,255,0.85)' }}>
                                        合計 <span style={{ color: '#fff', fontSize: '14px' }}>{rows.length}</span> 件
                                    </div>
                                    <div style={{ padding: '8px 14px', borderRadius: '10px', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', fontSize: '12px', fontWeight: 700, color: '#10b981' }}>
                                        新規 <span style={{ fontSize: '14px' }}>{newCount}</span> 件
                                    </div>
                                    <div style={{ padding: '8px 14px', borderRadius: '10px', background: dupCount ? 'rgba(245,158,11,0.12)' : 'rgba(255,255,255,0.03)', border: dupCount ? '1px solid rgba(245,158,11,0.4)' : '1px solid rgba(255,255,255,0.08)', fontSize: '12px', fontWeight: 700, color: dupCount ? '#f59e0b' : 'rgba(255,255,255,0.4)' }}>
                                        重複 <span style={{ fontSize: '14px' }}>{dupCount}</span> 件
                                    </div>
                                    {errorCount > 0 && (
                                        <div style={{ padding: '8px 14px', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', fontSize: '12px', fontWeight: 700, color: '#f87171' }}>
                                            エラー <span style={{ fontSize: '14px' }}>{errorCount}</span> 件（取込しません）
                                        </div>
                                    )}
                                    {dupCount > 0 && (
                                        <div style={{ padding: '8px 14px', borderRadius: '10px', background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.3)', fontSize: '12px', fontWeight: 700, color: '#60a5fa' }}>
                                            上書 {overwriteCount} / スキップ {skipCount}
                                        </div>
                                    )}
                                </div>

                                {/* Bulk actions for duplicates */}
                                {dupCount > 0 && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', padding: '10px 14px', background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: '10px' }}>
                                        <Info size={14} style={{ color: '#f59e0b', flexShrink: 0 }} />
                                        <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.85)', fontWeight: 600 }}>
                                            号機IDが既存と重複する行があります。一括で:
                                        </span>
                                        <button onClick={() => setAllDuplicatesAction('overwrite')} disabled={importing}
                                            style={{ padding: '6px 12px', fontSize: '11px', fontWeight: 700, borderRadius: '8px', background: 'rgba(59,130,246,0.18)', border: '1px solid rgba(59,130,246,0.4)', color: '#60a5fa', cursor: importing ? 'not-allowed' : 'pointer' }}>
                                            全て上書き
                                        </button>
                                        <button onClick={() => setAllDuplicatesAction('skip')} disabled={importing}
                                            style={{ padding: '6px 12px', fontSize: '11px', fontWeight: 700, borderRadius: '8px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.7)', cursor: importing ? 'not-allowed' : 'pointer' }}>
                                            全てスキップ
                                        </button>
                                    </div>
                                )}

                                {/* Row list */}
                                <div style={{ flex: 1, overflowY: 'auto', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '12px', background: 'rgba(0,0,0,0.2)' }}>
                                    <div style={{ display: 'grid', gridTemplateColumns: '120px 110px minmax(160px, 1fr) 120px 120px 200px', gap: '10px', padding: '10px 14px', position: 'sticky', top: 0, background: 'rgba(20,20,30,0.95)', backdropFilter: 'blur(8px)', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: '10px', fontWeight: 800, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
                                        <div>状態</div>
                                        <div>号機ID</div>
                                        <div>物件名</div>
                                        <div>メンテ月</div>
                                        <div>ステータス</div>
                                        <div style={{ textAlign: 'right' }}>処理</div>
                                    </div>
                                    {rows.map((r, idx) => {
                                        const sc = STATUS_COLORS[r.status] || STATUS_COLORS['未対応'];
                                        const hasError = r.action === 'error';
                                        const skipping = r.action === 'skip';
                                        return (
                                            <div key={idx} style={{
                                                display: 'grid', gridTemplateColumns: '120px 110px minmax(160px, 1fr) 120px 120px 200px', gap: '6px 10px',
                                                padding: '10px 14px', alignItems: 'center',
                                                borderBottom: '1px solid rgba(255,255,255,0.04)',
                                                opacity: skipping ? 0.45 : 1,
                                                background: hasError ? 'rgba(239,68,68,0.06)' : r.isDuplicate ? 'rgba(245,158,11,0.04)' : 'transparent',
                                            }}>
                                                <div>
                                                    {hasError ? (
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: 24, padding: '0 8px', fontSize: '10px', fontWeight: 800, borderRadius: '6px', background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.4)', lineHeight: 1, whiteSpace: 'nowrap' }}>
                                                            {r.where}
                                                        </span>
                                                    ) : r.isDuplicate ? (
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: 24, padding: '0 8px', fontSize: '10px', fontWeight: 800, borderRadius: '6px', background: 'rgba(245,158,11,0.15)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)', lineHeight: 1 }}>
                                                            重複
                                                        </span>
                                                    ) : (
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: 24, padding: '0 8px', fontSize: '10px', fontWeight: 800, borderRadius: '6px', background: 'rgba(16,185,129,0.13)', color: '#10b981', border: '1px solid rgba(16,185,129,0.35)', lineHeight: 1 }}>
                                                            新規
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: '12px', fontWeight: 700, color: '#fff', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }} title={r.unit_id}>{r.unit_id || '—'}</div>
                                                <div style={{ fontSize: '12px', fontWeight: 600, color: 'rgba(255,255,255,0.85)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }} title={r.name}>{r.name || <span style={{ color: 'rgba(255,255,255,0.3)' }}>—</span>}</div>
                                                <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.7)', fontFamily: 'monospace' }}>{r.maintenance_month || '—'}</div>
                                                <div>
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: 24, padding: '0 8px', fontSize: '10px', fontWeight: 700, borderRadius: '6px', background: sc.bg, color: sc.text, border: `1px solid ${sc.border}`, lineHeight: 1 }}>
                                                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: sc.dot }} />
                                                        {r.status}
                                                    </span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                                                    {hasError ? (
                                                        <span style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(248,113,113,0.85)', letterSpacing: '0.1em' }}>取込しない</span>
                                                    ) : r.isDuplicate ? (
                                                        <>
                                                            <button onClick={() => setImportRowAction(idx, 'overwrite')} disabled={importing}
                                                                style={{ padding: '5px 10px', fontSize: '10px', fontWeight: 800, borderRadius: '6px',
                                                                    background: r.action === 'overwrite' ? 'rgba(59,130,246,0.25)' : 'rgba(255,255,255,0.03)',
                                                                    border: r.action === 'overwrite' ? '1px solid rgba(59,130,246,0.5)' : '1px solid rgba(255,255,255,0.1)',
                                                                    color: r.action === 'overwrite' ? '#60a5fa' : 'rgba(255,255,255,0.55)',
                                                                    cursor: importing ? 'not-allowed' : 'pointer' }}>
                                                                上書き
                                                            </button>
                                                            <button onClick={() => setImportRowAction(idx, 'skip')} disabled={importing}
                                                                style={{ padding: '5px 10px', fontSize: '10px', fontWeight: 800, borderRadius: '6px',
                                                                    background: r.action === 'skip' ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)',
                                                                    border: r.action === 'skip' ? '1px solid rgba(255,255,255,0.25)' : '1px solid rgba(255,255,255,0.1)',
                                                                    color: r.action === 'skip' ? '#fff' : 'rgba(255,255,255,0.55)',
                                                                    cursor: importing ? 'not-allowed' : 'pointer' }}>
                                                                スキップ
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <span style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(16,185,129,0.7)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>追加</span>
                                                    )}
                                                </div>
                                                {hasError && (
                                                    <ul style={{ gridColumn: '2 / -1', margin: 0, padding: 0, listStyle: 'none', fontSize: '11px', fontWeight: 600, color: '#f87171', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                                                        {r.errors.map((msg, i) => <li key={i}>{msg}</li>)}
                                                    </ul>
                                                )}
                                                {!hasError && r.action === 'overwrite' && r.clearedFields.length > 0 && (
                                                    <div style={{ gridColumn: '2 / -1', fontSize: '11px', fontWeight: 600, color: '#f59e0b', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                                                        空欄のため、上書きすると登録済みの値を削除します: {r.clearedFields.join('・')}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Footer */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.25rem', gap: '12px' }}>
                                    <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>
                                        実行: <span style={{ color: '#fff', fontWeight: 800 }}>{applyCount}</span> 件
                                        <span style={{ color: 'rgba(255,255,255,0.3)', margin: '0 8px' }}>·</span>
                                        新規 <span style={{ color: '#10b981', fontWeight: 800 }}>{newCount}</span>
                                        <span style={{ color: 'rgba(255,255,255,0.3)', margin: '0 8px' }}>·</span>
                                        上書 <span style={{ color: '#60a5fa', fontWeight: 800 }}>{overwriteCount}</span>
                                        <span style={{ color: 'rgba(255,255,255,0.3)', margin: '0 8px' }}>·</span>
                                        スキップ <span style={{ color: 'rgba(255,255,255,0.5)', fontWeight: 800 }}>{skipCount}</span>
                                    </div>
                                    <div style={{ display: 'flex', gap: '10px' }}>
                                        <button onClick={() => setImportPreview(null)} disabled={importing}
                                            style={{ padding: '10px 20px', fontSize: '12px', fontWeight: 800, borderRadius: '10px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.85)', cursor: importing ? 'not-allowed' : 'pointer' }}>
                                            キャンセル
                                        </button>
                                        <button onClick={executeImport} disabled={importing || applyCount === 0}
                                            className="premium-btn-primary"
                                            style={{ padding: '10px 24px', fontSize: '12px', fontWeight: 800, opacity: (importing || applyCount === 0) ? 0.5 : 1, cursor: (importing || applyCount === 0) ? 'not-allowed' : 'pointer' }}>
                                            {importing ? '取込中...' : `${applyCount}件を取込`}
                                        </button>
                                    </div>
                                </div>
                            </motion.div>
                        </div>
                    );
                })()}
            </AnimatePresence>
            , document.body)}
        </div>
    );
};

export default ProjectList;
