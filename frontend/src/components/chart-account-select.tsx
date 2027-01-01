import React, { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { categoryGroups as groupsApi } from '@/lib/api'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { Check, ChevronsUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { CategoryGroup } from '@/types'

interface ChartAccountSelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> {
  value?: string
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void
  disabled?: boolean
  align?: 'start' | 'center' | 'end'
}

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function getSelectedAccountMeta(groups: CategoryGroup[] | undefined, value: string) {
  if (!value || !groups) {
    return { name: '', tooltip: '' }
  }
  for (const group of groups) {
    for (const cat of group.categories) {
      const found = cat.chart_accounts?.find(a => a.id === value)
      if (found) {
        const accountLabel = found.code ? `${found.code} - ${found.name}` : found.name
        const categoryLabel = cat.code ? `${cat.code} - ${cat.name}` : cat.name
        return {
          name: accountLabel,
          tooltip: `${group.name} › ${categoryLabel} › ${accountLabel}`,
        }
      }
    }
  }
  return { name: '', tooltip: '' }
}

export function ChartAccountSelect({
  className,
  value: propValue,
  onChange,
  disabled,
  name,
  align = 'start',
}: ChartAccountSelectProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [internalValue, setInternalValue] = useState('')
  const { data: groups } = useQuery({
    queryKey: ['category-groups'],
    queryFn: groupsApi.list,
  })

  const value = propValue !== undefined ? propValue : internalValue

  const selectedMeta = useMemo(
    () => getSelectedAccountMeta(groups, value),
    [groups, value]
  )

  const noCategoryLabel = t('transactions.noCategory')

  const filteredData = useMemo(() => {
    const tokens = normalizeSearchText(search.trim()).split(/\s+/).filter(Boolean)
    const hasQuery = tokens.length > 0

    const showNone =
      !hasQuery ||
      tokens.every(token => normalizeSearchText(noCategoryLabel).includes(token))

    const matchedGroups = (groups ?? [])
      .map(group => {
        const matchedCategories = group.categories
          .map(cat => {
            const accounts = cat.chart_accounts ?? []
            if (accounts.length === 0) return null

            const matchedAccounts = hasQuery
              ? accounts.filter(acc => {
                  const searchable = normalizeSearchText(
                    [group.code, group.name, cat.code, cat.name, acc.code, acc.name]
                      .filter(Boolean)
                      .join(' ')
                  )
                  return tokens.every(token => searchable.includes(token))
                })
              : accounts

            if (matchedAccounts.length === 0) return null

            return {
              ...cat,
              chart_accounts: matchedAccounts,
            }
          })
          .filter((cat): cat is NonNullable<typeof cat> => cat !== null)

        if (matchedCategories.length === 0) return null

        return {
          ...group,
          categories: matchedCategories,
        }
      })
      .filter((group): group is NonNullable<typeof group> => group !== null)

    return { groups: matchedGroups, showNoneOption: showNone }
  }, [groups, search, noCategoryLabel])

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setSearch('')
    }
  }

  const handleSelect = (currentValue: string) => {
    if (propValue === undefined) {
      setInternalValue(currentValue)
    }
    if (onChange) {
      const event = {
        target: { value: currentValue, name }
      } as React.ChangeEvent<HTMLSelectElement>
      onChange(event)
    }
    setSearch('')
    setOpen(false)
  }

  return (
    <>
      {name && <input type="hidden" name={name} value={value || ''} />}
      <Popover open={open} onOpenChange={handleOpenChange} modal={true}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            title={selectedMeta.tooltip || undefined}
            className={cn(
              'w-full justify-between font-normal bg-background border-border',
              !value && 'text-muted-foreground',
              className
            )}
          >
            <span className="truncate text-left flex-1 min-w-0">
              {selectedMeta.name || noCategoryLabel}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align={align}
          collisionPadding={16}
          className="w-[max(var(--radix-popover-trigger-width),26rem)] max-w-[calc(100vw-2rem)] p-0"
        >
          <Command shouldFilter={false}>
            <CommandInput
              value={search}
              onValueChange={setSearch}
              placeholder={t('common.search', 'Pesquisar...')}
            />
            <CommandList className="max-h-[340px]">
              <CommandEmpty>{t('common.noResults', 'Nenhum resultado encontrado.')}</CommandEmpty>

              {filteredData.showNoneOption && (
                <CommandGroup className="p-1">
                  <CommandItem
                    value="__none__"
                    onSelect={() => handleSelect('')}
                    className="cursor-pointer items-center gap-2 px-2 py-1.5 text-muted-foreground"
                  >
                    <Check
                      className={cn(
                        'size-4 shrink-0 text-primary',
                        !value ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <span className="text-sm">{noCategoryLabel}</span>
                  </CommandItem>
                </CommandGroup>
              )}

              {filteredData.groups.map((group, groupIndex) => (
                <div
                  key={group.id}
                  className={cn(
                    (groupIndex > 0 || filteredData.showNoneOption) && 'border-t border-border/60 mt-1 pt-1'
                  )}
                >
                  <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground select-none">
                    {group.code ? `${group.code} - ` : ''}{group.name}
                  </div>
                  {group.categories.map(cat => (
                    <CommandGroup key={cat.id} className="p-1 pt-0.5">
                      <div className="px-2 py-1 mb-0.5 text-xs font-semibold text-foreground/80 bg-muted/50 rounded-sm select-none leading-snug whitespace-normal break-words">
                        {cat.code ? `${cat.code} - ` : ''}{cat.name}
                      </div>
                      {cat.chart_accounts.map(acc => (
                        <CommandItem
                          key={acc.id}
                          value={acc.id}
                          onSelect={() => handleSelect(acc.id)}
                          className="cursor-pointer items-start gap-2 pl-2.5 pr-2 py-1.5"
                        >
                          <Check
                            className={cn(
                              'size-4 shrink-0 mt-0.5 text-primary',
                              value === acc.id ? 'opacity-100' : 'opacity-0'
                            )}
                          />
                          <div className="flex-1 min-w-0 text-sm leading-snug whitespace-normal break-words">
                            {acc.code && (
                              <span className="font-mono text-xs text-muted-foreground mr-1.5">
                                {acc.code}
                              </span>
                            )}
                            <span>{acc.name}</span>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  ))}
                </div>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </>
  )
}
