export interface ValveGPIOController {
  setInletValve(chamber: number, open: boolean): void;
  setOutletValve(chamber: number, open: boolean): void;
  setEmptyTankValve(chamber: number, open: boolean): void;
  getStatus(): any;
}

export class ValveController {
  private gpio: ValveGPIOController;

  constructor(gpio: ValveGPIOController) {
    this.gpio = gpio;
  }

  async controlValve(chamber: number, action: string, value?: boolean): Promise<void> {
    switch (action) {
      case 'openInlet':
        this.gpio.setInletValve(chamber, true);
        break;
      case 'closeInlet':
        this.gpio.setInletValve(chamber, false);
        break;
      case 'openOutlet':
        this.gpio.setOutletValve(chamber, true);
        break;
      case 'closeOutlet':
        this.gpio.setOutletValve(chamber, false);
        break;
      case 'openEmptyTank':
        this.gpio.setEmptyTankValve(chamber, true);
        break;
      case 'closeEmptyTank':
        this.gpio.setEmptyTankValve(chamber, false);
        break;
      case 'set':
        if (value !== undefined) {
          // Generic set - assume inlet valve
          this.gpio.setInletValve(chamber, value);
        }
        break;
      default:
        throw new Error(`Unknown valve action: ${action}`);
    }
  }

  getStatus(): any {
    return {
      available: true,
      gpioStatus: this.gpio.getStatus(),
    };
  }

  cleanup(): void {
    // Cleanup handled by GPIOManager
  }
}

