import { Driver, PenKey, PenMode, PenKeyOperation } from '@kit.TestKit';
import { BusinessError } from '@kit.BasicServicesKit';

@Entry
@Component
struct Index {
  private async simulate(key: PenKey, operation: PenKeyOperation): Promise<void> {
    try {
      const driver = Driver.create();
      await driver.triggerPenKey(key, PenMode.AIR_MOUSE, operation);
      console.info(`PenEventProbe: OK ${key} ${operation}`);
    } catch (error) {
      const failure = error as BusinessError;
      console.error(`PenEventProbe: Failed ${key} ${operation}: ${failure.code} ${failure.message}`);
    }
  }

  build() {
    Column({ space: 20 }) {
      Button('Handwriting click').onClick((): void => { this.simulate(PenKey.HANDWRITING, PenKeyOperation.CLICK); })
      Button('Handwriting double').onClick((): void => { this.simulate(PenKey.HANDWRITING, PenKeyOperation.DOUBLE_CLICK); })
      Button('Smart click').onClick((): void => { this.simulate(PenKey.SMART, PenKeyOperation.CLICK); })
      TextInput({ placeholder: 'Type here' })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .focusable(true)
    .defaultFocus(true)
    .onKeyPreIme((event: KeyEvent): boolean => {
      console.info(`PenEventProbe: key ${event.keyCode} type ${event.type} source ${event.keySource} device ${event.deviceId}`);
      return false;
    })
    .onAxisEvent((event: AxisEvent): void => {
      console.info(`PenEventProbe: axis action ${event.action}`);
    })
  }
}
