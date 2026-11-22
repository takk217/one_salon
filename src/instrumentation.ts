/** サーバーが立ち上がったときに1回だけ呼ばれます。夜のまとめとバックアップの時計を動かします。 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
  }
}
