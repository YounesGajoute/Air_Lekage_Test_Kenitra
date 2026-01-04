import { ReactNode, MouseEvent } from 'react'
import { colors } from '../../lib/colors'

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'warning' | 'success' | 'ghost'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps {
  children: ReactNode
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void
  disabled?: boolean
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: React.ComponentType<any>
  fullWidth?: boolean
  style?: React.CSSProperties
  className?: string
  title?: string
}

const variantStyles: Record<ButtonVariant, { bg: string; hover: string; text: string }> = {
  primary: { bg: colors.primary, hover: '#1565C0', text: 'white' },
  secondary: { bg: colors.textSecondary, hover: '#424242', text: 'white' },
  danger: { bg: colors.error, hover: '#C62828', text: 'white' },
  warning: { bg: '#f59e0b', hover: '#d97706', text: 'white' },
  success: { bg: '#10B981', hover: '#059669', text: 'white' },
  ghost: { bg: 'transparent', hover: colors.grey, text: colors.text },
}

const sizeStyles: Record<ButtonSize, { padding: string; fontSize: string; gap: string }> = {
  sm: { padding: '8px 16px', fontSize: '14px', gap: '8px' },
  md: { padding: '12px 24px', fontSize: '16px', gap: '10px' },
  lg: { padding: '14px 28px', fontSize: '16px', gap: '10px' },
}

export function Button({
  children,
  onClick,
  disabled = false,
  variant = 'primary',
  size = 'md',
  icon: Icon,
  fullWidth = false,
  style,
  className,
  title,
}: ButtonProps) {
  const variantStyle = variantStyles[variant]
  const sizeStyle = sizeStyles[size]

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={className}
      style={{
        padding: sizeStyle.padding,
        fontSize: sizeStyle.fontSize,
        fontWeight: '600',
        color: variantStyle.text,
        backgroundColor: disabled ? colors.textSecondary : variantStyle.bg,
        border: variant === 'ghost' ? `1px solid ${colors.border}` : 'none',
        borderRadius: '8px',
        cursor: disabled ? 'not-allowed' : 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: sizeStyle.gap,
        opacity: disabled ? 0.6 : 1,
        transition: 'all 0.2s',
        width: fullWidth ? '100%' : 'auto',
        ...style,
      }}
      onMouseEnter={(e) => {
        if (!disabled && variantStyle.hover) {
          e.currentTarget.style.backgroundColor = variantStyle.hover
          e.currentTarget.style.opacity = '0.9'
        }
      }}
      onMouseLeave={(e) => {
        if (!disabled) {
          e.currentTarget.style.backgroundColor = disabled ? colors.textSecondary : variantStyle.bg
          e.currentTarget.style.opacity = disabled ? 0.6 : 1
        }
      }}
    >
      {Icon && <Icon size={20} color={variantStyle.text} />}
      {children}
    </button>
  )
}

