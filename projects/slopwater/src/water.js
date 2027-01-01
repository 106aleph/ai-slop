// 水そのもの。GLSL の部品を、決まった順に動かす
/** 指のまわり。縦の長さを 1 とする */
const FINGER = 0.035;

export function pour(canvas, sources, height = 176) {
  height = Math.round(height / 8) * 8;
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;

  const shader = (kind, source) => {
    const one = gl.createShader(kind);
    gl.shaderSource(one, source);
    gl.compileShader(one);
    if (!gl.getShaderParameter(one, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(one));
    return one;
  };
  let programs, fields, levels;
  const aspect = canvas.width / canvas.height;
  const small = [Math.round(height * aspect / 8) * 8, height];
  let big = [canvas.width, canvas.height];
  const cell = [1 / small[0], 1 / small[1]];

  const field = ([width, high], inside = gl.RGBA16F, type = gl.HALF_FLOAT, smooth = gl.LINEAR) => {
    const make = () => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, smooth], [gl.TEXTURE_MAG_FILTER, smooth], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
      gl.texImage2D(gl.TEXTURE_2D, 0, inside, width, high, 0, gl.RGBA, type, null);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { texture, frame };
    };
    return { now: make(), next: make(), width, high };
  };
  /** 1 つの部品を、`into` に向けて動かす。`into` がなければ、画面に出す */
  const run = (name, into, given) => {
    const { program, spots } = programs[name];
    gl.useProgram(program);
    let unit = 0;
    for (const [key, value] of Object.entries(given)) {
      const spot = spots[key];
      if (!spot) continue;
      if (value.now) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, value.now.texture); gl.uniform1i(spot, unit++); }
      else if (value instanceof WebGLTexture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, value); gl.uniform1i(spot, unit++); }
      else if (key === 'kind') gl.uniform1i(spot, value);
      else if (Array.isArray(value)) gl[`uniform${value.length}f`](spot, ...value);
      else gl.uniform1f(spot, value);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, into ? into.next.frame : null);
    gl.viewport(0, 0, into ? into.width : canvas.width, into ? into.high : canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (into) [into.now, into.next] = [into.next, into.now];
  };

  const begin = () => {
    gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
    gl.bindVertexArray(gl.createVertexArray());
    programs = Object.fromEntries(Object.entries(sources).filter(([name]) => name !== 'quad').map(([name, source]) => {
      const program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, sources.quad));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, source));
      gl.linkProgram(program);
      const spots = Object.fromEntries(Array.from({ length: gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) ?? 0 }, (_, i) => gl.getActiveUniform(program, i).name).map((each) => [each, gl.getUniformLocation(program, each)]));
      return [name, { program, spots }];
    }));
    fields = { flow: field(small), spin: field(small), ink: field(big), wall: field(big, gl.RGBA8, gl.UNSIGNED_BYTE) };
    // 押し合いは、粗いマスから順に解く。遠くまで押し合うのを、細かいマスだけで解くと、何百回もかかる
    const exact = gl.getExtension('EXT_color_buffer_float') && gl.getExtension('OES_texture_float_linear');
    // 差がほしいので、できるだけ細かい数で持つ
    const fine = (size) => exact ? field(size, gl.RGBA32F, gl.FLOAT) : field(size);
    levels = [1, 2, 4, 8].map((part) => { const size = small.map((one) => one / part); return { push: fine(size), leak: fine(size), cell: size.map((one) => 1 / one) }; });
    Object.assign(fields, { push: levels[0].push, leak: levels[0].leak });
  };
  begin();
  let time = 0;
  const water = {
    aspect, small, river: 0, lift: 0, swirl: 9, fade: 0.97, rounds: 14,
    clear() { begin(); time = 0; },
    step(dt) {
      const { flow, push, leak, spin, ink, wall } = fields, { river, lift, swirl } = water;
      time += dt;
      run('carry', flow, { flow, cell, dt, keep: 0.9 });
      run('curl', spin, { flow, cell });
      run('force', flow, { flow, spin, ink, wall, cell, dt, swirl, lift, river, time });
      run('divergence', leak, { flow, cell });
      for (let i = 1; i < levels.length; i++) run('resize', levels[i].leak, { what: levels[i - 1].leak, times: 4 });
      for (let i = levels.length - 1; i >= 0; i--) {
        const level = levels[i];
        const above = levels[i + 1];
        run('resize', level.push, { what: (above ?? level).push, times: above ? 1 : 0 });
        for (let round = 0; round < water.rounds; round++) run('pressure', level.push, { ...level, wall, river });
      }
      run('project', flow, { flow, push, wall, cell, river });
      run('advect', ink, { flow, what: ink, wall, cell, dt, keep: water.fade });
    },
    /** インクと絵の細かさを半分にする。中身は残す。遅い機械のため */
    lighten() {
      big = big.map((one) => one >> 1);
      [canvas.width, canvas.height] = big;
      for (const [name, ...kind] of [['ink'], ['wall', gl.RGBA8, gl.UNSIGNED_BYTE]]) {
        const old = fields[name];
        fields[name] = field(big, ...kind);
        run('resize', fields[name], { what: old, times: 1 });
        for (const { texture, frame } of [old.now, old.next]) { gl.deleteTexture(texture); gl.deleteFramebuffer(frame); }
      }
    },
    /** 流れを足す。速さは、1 秒に何マス進むか */
    stir(a, b, speed, radius = FINGER) { run('splat', fields.flow, { what: fields.flow, wall: fields.wall, a, b, aspect, radius, add: [...speed, 0, 0], limit: 900 }); },
    drip(a, b, color, heat = 0, radius = FINGER) { run('splat', fields.ink, { what: fields.ink, wall: fields.wall, a, b, aspect, radius, add: [...color, heat], limit: 6 }); },
    stone(a, b, put = 1, radius = 0.03) { run('stone', fields.wall, { wall: fields.wall, a, b, aspect, radius, put }); },
    /** 絵の、不透明なところを、インクか岩にする */
    stamp(picture, color) {
      const shape = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shape);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      const into = color ? fields.ink : fields.wall;
      run('word', into, { what: into, shape, add: color ? [...color, 0] : [1, 0, 0, 0] });
      gl.deleteTexture(shape);
    },
    show(kind = 0) { run('view', null, { ...fields, dot_size: [1 / canvas.width, 1 / canvas.height], kind }); },
    /** 中身の数を読む。テスト用 */
    read(name) {
      const { now, width, high } = fields[name], out = new Float32Array(width * high * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, now.frame);
      if (name === 'wall') { const bytes = new Uint8Array(out.length); gl.readPixels(0, 0, width, high, gl.RGBA, gl.UNSIGNED_BYTE, bytes); return Float32Array.from(bytes, (one) => one / 255); }
      gl.readPixels(0, 0, width, high, gl.RGBA, gl.FLOAT, out);
      return out;
    },
  };
  return water;
}
