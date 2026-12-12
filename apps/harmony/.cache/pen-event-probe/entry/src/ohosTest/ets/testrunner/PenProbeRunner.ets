import { Driver, PenKey, PenMode, PenKeyOperation, abilityDelegatorRegistry, TestRunner } from '@kit.TestKit';
import { BusinessError } from '@kit.BasicServicesKit';

export default class PenProbeRunner implements TestRunner {
  onPrepare(): void {}

  async onRun(): Promise<void> {
    const delegator = abilityDelegatorRegistry.getAbilityDelegator();
    await delegator.startAbility({ bundleName: 'com.misaka.penprobe', moduleName: 'entry', abilityName: 'EntryAbility' });
    const driver = Driver.create();
    await driver.delayMs(1200);
    await driver.triggerKey(2069);
    const keys: PenKey[] = [PenKey.HANDWRITING, PenKey.HANDWRITING, PenKey.SMART];
    const operations: PenKeyOperation[] = [PenKeyOperation.CLICK, PenKeyOperation.DOUBLE_CLICK, PenKeyOperation.CLICK];
    for (let index = 0; index < keys.length; index++) {
      await driver.delayMs(450);
      try {
        await driver.triggerPenKey(keys[index], PenMode.AIR_MOUSE, operations[index]);
        console.info(`PenEventProbe: runner OK ${keys[index]} ${operations[index]}`);
      } catch (error) {
        const failure = error as BusinessError;
        console.error(`PenEventProbe: runner Failed ${keys[index]} ${operations[index]}: ${failure.code} ${failure.message}`);
      }
    }
    await delegator.finishTest('Pen probe completed', 0);
  }
}
