// 命令を読み解くところ。16 本の線を見て、どこを動かすか決める
module reader (
    input [15:0] code,
    output [2:0] rd,
    output [2:0] ra,
    output [2:0] rb,
    output [2:0] how,
    output [7:0] number,
    output keep,      // 棚にしまう
    output use_number,  // b のかわりに、命令に書いてある数を使う
    output load,
    output store,
    output jump,
    output if_zero,
    output if_not,
    output call,
    output back,
    output listen,
    output show,
    output halt
);
  wire [3:0] op = code[15:12];
  wire near = op == 4'd4 || op == 4'd5;
  assign load = op == 4'd4;
  assign store = op == 4'd5;
  assign jump = op == 4'd6;
  assign if_zero = op == 4'd7;
  assign if_not = op == 4'd8;
  assign call = op == 4'd9;
  assign back = op == 4'd10;
  assign listen = op == 4'd11;
  assign show = op == 4'd12;
  assign halt = op == 4'd15;
  assign rd = code[11:9];
  // 「入れる」「足す数」のように、自分を直すものは、自分を a に出す
  assign ra = op == 4'd0 || near ? code[8:6] : code[11:9];
  assign rb = store ? code[11:9] : code[5:3];
  assign how = op == 4'd0 ? code[2:0] : op == 4'd3 ? 3'd2 : 3'd0;
  assign use_number = op != 4'd0;
  assign number = near ? {2'b0, code[5:0]} : code[7:0];
  assign keep = op <= 4'd4 || call || listen;
endmodule
