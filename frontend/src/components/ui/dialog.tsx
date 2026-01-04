import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { colors } from '../../lib/colors'

interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
}

export function Dialog({ open, onOpenChange, children }: DialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {children}
    </DialogPrimitive.Root>
  )
}

export function DialogContent({ children, style, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          zIndex: 1000,
        }}
      />
      <DialogPrimitive.Content
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          backgroundColor: colors.white,
          borderRadius: '10px',
          padding: '20px',
          boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
          zIndex: 1001,
          maxWidth: '90vw',
          maxHeight: '90vh',
          overflow: 'auto',
          ...style,
        }}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            padding: '5px',
            cursor: 'pointer',
            backgroundColor: 'transparent',
            border: 'none',
            borderRadius: '4px',
          }}
        >
          <X size={20} />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

export function DialogHeader({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div style={{ marginBottom: '20px' }} {...props}>
      {children}
    </div>
  )
}

export function DialogTitle({ children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <DialogPrimitive.Title
      style={{
        fontSize: '20px',
        fontWeight: 'bold',
        fontFamily: 'Arial, sans-serif',
      }}
      {...props}
    >
      {children}
    </DialogPrimitive.Title>
  )
}

export function DialogDescription({ children, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <DialogPrimitive.Description
      style={{
        fontSize: '14px',
        color: colors.textSecondary,
        marginTop: '8px',
      }}
      {...props}
    >
      {children}
    </DialogPrimitive.Description>
  )
}

