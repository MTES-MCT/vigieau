import { CronService } from './cron.service';

describe('CronService', () => {
  function setup(acquired: boolean) {
    const runner = {
      connect: jest.fn(),
      release: jest.fn(),
      query: jest
        .fn()
        .mockResolvedValueOnce([{ acquired }])
        .mockResolvedValueOnce([{ released: true }]),
    };
    const service = new CronService({ createQueryRunner: () => runner } as any);
    return { runner, service };
  }
  it('does not prepare or unlock a job already running', async () => {
    const { runner, service } = setup(false);
    const task = jest.fn();
    expect(runner.query).not.toHaveBeenCalled();
    await expect(service.withMailLock(task)).resolves.toBeNull();
    expect(task).not.toHaveBeenCalled();
    expect(runner.query).toHaveBeenCalledTimes(1);
    expect(runner.release).toHaveBeenCalled();
  });
  it('uses the same session through failure and releases the legacy lock', async () => {
    const { runner, service } = setup(true);
    const task = jest.fn().mockRejectedValue(new Error('failed'));
    await expect(service.withMailLock(task)).rejects.toThrow('failed');
    expect(task).toHaveBeenCalledWith(runner);
    expect(runner.query.mock.calls).toEqual([
      [expect.stringContaining('try_advisory_lock'), ['5944578563374335']],
      [expect.stringContaining('advisory_unlock'), ['5944578563374335']],
    ]);
    expect(runner.release).toHaveBeenCalled();
  });
});
