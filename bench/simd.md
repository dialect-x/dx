# Scalar and SIMD applications

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Fixed-step motion

Run `./dx run --workspace . --allow-clock bench/motion/main.dx` with the self-hosted compiler and Wasmtime C SDK.
The [benchmark](motion/main.dx) compares the [motion package](../support/vendor/physics/motion.dx) with a scalar loop that also uses separate arrays for each coordinate and velocity.
Both paths start from the same points, update vertical velocity before position and apply the same floor response.
The timed interval includes only repeated steps on resident arrays.
Each sample starts with fresh arrays and compares every final field bit for bit after timing.
The benchmark alternates execution order and reports the median of nine pairs after two warmup pairs.

### Recorded motion timings

On an Intel Core i9-9980HK with Wasmtime 48.0.11 on Linux x86-64, pinning the command to one logical CPU with `taskset -c 4` gave the following sample.

| Points | Steps | Scalar ms | SIMD ms | Speedup |
| ---: | ---: | ---: | ---: | ---: |
| 17 | 123,360 | 50.43 | 16.37 | 3.08× |
| 4,099 | 512 | 47.40 | 11.81 | 4.01× |
| 65,536 | 32 | 46.90 | 11.88 | 3.95× |

These numbers describe the integration loop for independent points.
Packing, snapshots, startup and interactions between bodies would change the cost of a complete frame.

## Paired indicators

Run `./dx run --workspace . --allow-clock bench/indicator/main.dx` with the self-hosted compiler and Wasmtime C SDK.
The [benchmark](indicator/main.dx) computes a period of 20 over two deterministic price histories of 65,536 observations each.
It compares two scalar binary64 passes with one SIMD pass over the same prices.
The arrays are resident before timing and each sample repeats the calculation 16 times.
After each pair it checks both output lanes against the scalar baseline with an absolute tolerance of 1e-12.
Both versions use compensated sums for the sliding mean and the initial exponential mean.
The benchmark alternates order and takes medians of nine samples after two warmup pairs.

### Recorded indicator timings and sizes

On an AMD Ryzen 9 7950X3D running Linux x86-64 with Wasmtime 48.0.11 and `taskset -c 4`, the measured times for 16 repetitions were as follows.

| Indicator | Scalar ms | SIMD ms | Speedup |
| --- | ---: | ---: | ---: |
| Simple moving average | 5.16 | 2.68 | 1.93× |
| Exponential moving average | 3.94 | 1.98 | 1.99× |
| Relative strength index | 15.81 | 2.81 | 5.63× |

Building `indicator.dx` with `./dx build --module` produced a 1,092-byte module.
The [host adapter](../support/vendor/technical-analysis/kernel.dx) including all three algorithms and exported linear memory occupied 1,375 bytes.
A consumer exposing only the [twenty-observation SMA example](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/stable/finance/technical-analysis/README.md) produced a 553-byte module.
These sizes are uncompressed and exclude the runtime.

For the adapter, run the [Python verification](../verify/indicators.md) with `--timings`.
The median of 19 calls after four warmups was 0.319 ms for SMA, 0.275 ms for EMA and 0.328 ms for RSI on the same CPU with the Wasmtime 51 Python bindings.
Each call processes 65,536 pairs once and includes the host call, GC allocation and transfers between Wasm linear memory and the GC array.
Preparing the input in Python, copying it into linear memory and reading the results from Python are outside that timer.
