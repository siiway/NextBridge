import type { LucideIcon } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { AnimatedNumber } from '@/components/ui/animated-number'
import { cn } from '@/lib/utils'

interface StatCardProps {
  title: string
  icon: LucideIcon
  value?: number
  valueText?: string
  format?: (value: number) => string
  subtitle?: string
  loading?: boolean
  className?: string
}

export function StatCard({
  title,
  icon: Icon,
  value,
  valueText,
  format,
  subtitle,
  loading = false,
  className,
}: StatCardProps) {
  return (
    <Card className={cn('app-interactive-card', className)}>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        <Icon className="text-muted-foreground" />
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {loading ? (
          <Skeleton className="h-8 w-24" />
        ) : valueText !== undefined ? (
          <span className="text-2xl font-semibold tabular-nums">{valueText}</span>
        ) : (
          <AnimatedNumber
            value={value ?? 0}
            format={format}
            className="text-2xl font-semibold tabular-nums"
          />
        )}
        {subtitle && (
          <span className="text-xs text-muted-foreground tabular-nums">{subtitle}</span>
        )}
      </CardContent>
    </Card>
  )
}
