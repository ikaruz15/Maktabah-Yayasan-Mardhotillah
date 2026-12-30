import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

interface SearchableSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  allowCustom?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Pilih...',
  searchPlaceholder = 'Cari...',
  disabled = false,
  allowCustom = false,
  id,
  ariaLabel,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.hint && opt.hint.toLowerCase().includes(q))
    );
  }, [options, query]);

  const selectedLabel =
    options.find((opt) => opt.value === value)?.label || value || placeholder;

  const canCreateCustom =
    allowCustom &&
    query.trim().length > 0 &&
    !options.some((opt) => opt.value.toLowerCase() === query.trim().toLowerCase());

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className="w-full px-3 py-2 text-sm text-left border border-slate-200 rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-500 flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 transition-colors cursor-pointer disabled:cursor-not-allowed"
      >
        <span className={`truncate ${value ? 'text-slate-900' : 'text-slate-400'}`}>
          {selectedLabel}
        </span>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && !disabled && (
        <div className="absolute left-0 right-0 z-50 mt-1 bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm">
          <div className="p-2 border-b border-slate-100 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />
          </div>
          <ul role="listbox" className="max-h-52 overflow-y-auto py-1">
            {filtered.map((opt) => {
              const selected = opt.value === value;
              return (
                <li key={opt.value}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-sm flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer ${
                      selected ? 'bg-teal-50/70 text-teal-900 font-medium' : 'text-slate-700'
                    }`}
                  >
                    <span className="min-w-0 truncate">
                      <span>{opt.label}</span>
                      {opt.hint && (
                        <span className="text-xs text-slate-400 ml-1.5">{opt.hint}</span>
                      )}
                    </span>
                    {selected && <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />}
                  </button>
                </li>
              );
            })}
            {canCreateCustom && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    onChange(query.trim());
                    setOpen(false);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-teal-800 hover:bg-teal-50 border-t border-slate-100 cursor-pointer"
                >
                  Gunakan &ldquo;{query.trim()}&rdquo;
                </button>
              </li>
            )}
            {filtered.length === 0 && !canCreateCustom && (
              <li className="px-3 py-3 text-xs text-slate-400 text-center">
                Tidak ada pilihan cocok
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
