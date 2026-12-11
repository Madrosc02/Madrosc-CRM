import { Calendar, ChevronDown, Plus, RefreshCw } from 'lucide-react'
import type { DashboardFilterOptions, DashboardFilters, FilterOption } from './types'

interface PageHeaderProps {
  title: string
  subtitle: string
  filters: DashboardFilters
  filterOptions: DashboardFilterOptions
  dataSourceNote?: string
  lastRefreshedLabel?: string
  onRefresh?: () => void
  onFilterChange: (filters: DashboardFilters) => void
  onCreateNew: () => void
}

export function PageHeader({
  title,
  subtitle,
  filters,
  filterOptions,
  dataSourceNote,
  lastRefreshedLabel,
  onRefresh,
  onFilterChange,
  onCreateNew,
}: PageHeaderProps) {
  const update = (key: keyof DashboardFilters) => (value: string) => onFilterChange({ ...filters, [key]: value })

  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 id="page-title" className="text-balance text-2xl font-bold tracking-tight text-foreground md:text-[28px]">
            {title}
          </h1>
          <p className="text-pretty text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
        >
          <Plus className="size-4" aria-hidden="true" />
          Add Client
        </button>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dashboard filters">
          <FilterSelect
            id="filter-period"
            label="Period"
            value={filters.period}
            options={filterOptions.periods}
            onChange={update('period')}
            leadingIcon
          />
          <FilterSelect
            id="filter-territory"
            label="Territory"
            value={filters.territory}
            options={filterOptions.territories}
            onChange={update('territory')}
          />
          <FilterSelect
            id="filter-division"
            label="Division"
            value={filters.division}
            options={filterOptions.divisions}
            onChange={update('division')}
          />
          <FilterSelect
            id="filter-owner"
            label="Sales Executive"
            value={filters.owner}
            options={filterOptions.owners}
            onChange={update('owner')}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {dataSourceNote && <span>{dataSourceNote}</span>}
          {lastRefreshedLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>Last refreshed {lastRefreshedLabel}</span>
            </>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              title="Refresh data"
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              <RefreshCw className="size-3" aria-hidden="true" />
              Refresh
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

interface FilterSelectProps {
  id: string
  label: string
  value: string
  options: FilterOption[]
  onChange: (value: string) => void
  leadingIcon?: boolean
}

function FilterSelect({ id, label, value, options, onChange, leadingIcon }: FilterSelectProps) {
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      {leadingIcon && (
        <Calendar
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground"
          aria-hidden="true"
        />
      )}
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`h-9 appearance-none rounded-md border border-border bg-card pr-8 text-sm font-medium text-foreground shadow-xs hover:bg-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer ${
          leadingIcon ? 'pl-9' : 'pl-3'
        }`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
    </div>
  )
}
