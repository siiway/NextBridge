import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/context/i18n-context'
import type { DetailSection } from '@/types'

interface ProgressItem {
  key: string
  label: string
  total?: number | null
  remaining?: number | null
  active?: boolean
}

export function DetailSections({ sections }: { sections: DetailSection[] }) {
  const { t } = useI18n()
  if (!sections.length) return null

  return (
    <div className="flex flex-col gap-3">
      {sections.map((sec) => {
        if (sec.kind === 'alert') {
          const obj =
            sec.data && typeof sec.data === 'object'
              ? (sec.data as Record<string, unknown>)
              : null
          const title = obj && 'title' in obj ? String(obj.title || '') : ''
          const msg = obj && 'message' in obj ? String(obj.message || '') : String(sec.data || '')
          const rawVariant = obj && typeof obj.variant === 'string' ? obj.variant : 'default'
          const variant: 'default' | 'info' | 'success' | 'warning' | 'destructive' =
            rawVariant === 'destructive' ||
            rawVariant === 'warning' ||
            rawVariant === 'success' ||
            rawVariant === 'info'
              ? rawVariant
              : 'default'
          return (
            <Alert key={sec.id} variant={variant}>
              {title && <AlertTitle>{title}</AlertTitle>}
              <AlertDescription>{msg}</AlertDescription>
            </Alert>
          )
        }

        if (sec.kind === 'kv_grid' && sec.data && typeof sec.data === 'object') {
          const entries = Object.entries(sec.data as Record<string, unknown>)
          return (
            <Card key={sec.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{sec.title}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                {entries.map(([k, v]) => (
                  <div key={k} className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">{k}</span>
                    <span className="truncate font-medium tabular-nums">{String(v ?? '—')}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )
        }

        if (sec.kind === 'progress_bars' && Array.isArray(sec.data)) {
          const items = sec.data as ProgressItem[]
          return (
            <Card key={sec.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{sec.title}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {items.map((item) => {
                  const total = item.total ?? 0
                  const remaining = item.remaining ?? 0
                  const pct = total > 0 ? Math.max(0, Math.min(100, (remaining / total) * 100)) : 0
                  return (
                    <div key={item.key} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium">{item.label}</span>
                        <div className="flex items-center gap-1.5 text-muted-foreground tabular-nums">
                          <span>
                            {remaining.toLocaleString()} / {total.toLocaleString()}
                          </span>
                          {item.active === false && <Badge variant="outline">{t('detail.disabled')}</Badge>}
                        </div>
                      </div>
                      <Progress value={pct} />
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )
        }

        if (sec.kind === 'badge_list' && Array.isArray(sec.data)) {
          return (
            <Card key={sec.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{sec.title}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-1.5">
                {sec.data.map((item, i) => (
                  <Badge key={i} variant="secondary">
                    {String(item)}
                  </Badge>
                ))}
              </CardContent>
            </Card>
          )
        }

        if (sec.kind === 'table') {
          let columns: string[] = []
          let rows: unknown[][] = []
          if (
            sec.data &&
            typeof sec.data === 'object' &&
            !Array.isArray(sec.data) &&
            'columns' in sec.data &&
            'rows' in sec.data
          ) {
            const obj = sec.data as { columns: unknown[]; rows: unknown[][] }
            columns = Array.isArray(obj.columns) ? obj.columns.map(String) : []
            rows = Array.isArray(obj.rows) ? obj.rows : []
          } else if (
            Array.isArray(sec.data) &&
            sec.data.length > 0 &&
            typeof sec.data[0] === 'object'
          ) {
            const objs = sec.data as Array<Record<string, unknown>>
            columns = Object.keys(objs[0] || {})
            rows = objs.map((o) => columns.map((c) => o[c]))
          }
          if (columns.length > 0) {
            return (
              <Card key={sec.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{sec.title}</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {columns.map((c) => (
                          <TableHead key={c}>{c}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((r, ri) => (
                        <TableRow key={ri}>
                          {columns.map((c, ci) => (
                            <TableCell key={c} className="text-xs tabular-nums">
                              {String(r[ci] ?? '—')}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )
          }
        }

        return null
      })}
    </div>
  )
}
