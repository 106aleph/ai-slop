// 全体。1 拍で、1 つの命令を最後まで終わらせる
module cpu (
    input clk,
    input reset,
    input [15:0] code,     // いまの番地の命令
    input [7:0] data_in,   // 読んだもの
    input [7:0] buttons,
    output [7:0] pc,
    output [7:0] address,
    output [7:0] data_out,
    output store,
    output reg [7:0] lamp,
    output reg stopped,
    output [63:0] shelves
);
  wire [2:0] rd, ra, rb, how;
  wire [7:0] number, a, b, y;
  wire keep, use_number, load, jump, if_zero, if_not, call, back, listen, show, halt;
  wire store_now;
  reader reader (
      .code(code), .rd(rd), .ra(ra), .rb(rb), .how(how), .number(number), .keep(keep), .use_number(use_number),
      .load(load), .store(store_now), .jump(jump), .if_zero(if_zero), .if_not(if_not), .call(call), .back(back),
      .listen(listen), .show(show), .halt(halt)
  );
  wire go = !reset && !stopped;
  wire is_set = code[15:12] == 4'd1;
  alu alu (.a(a), .b(use_number ? number : b), .how(how), .y(y));
  wire [7:0] after;
  shelf shelf (
      .clk(clk), .reset(reset), .write(go && keep), .to(rd), .from_a(ra), .from_b(rb), .a(a), .b(b), .all(shelves),
      .value(is_set ? number : load ? data_in : call ? after : listen ? buttons : y)
  );
  wire zero = a == 8'd0;
  counter counter (
      .clk(clk), .reset(reset), .go(go && !halt), .leap(jump || call || back || (if_zero && zero) || (if_not && !zero)),
      .to(back ? a : number), .pc(pc), .after(after)
  );
  assign address = y;
  assign data_out = b;
  assign store = go && store_now;
  always @(posedge clk)
    if (reset) begin
      lamp <= 8'd0;
      stopped <= 1'b0;
    end else if (go) begin
      if (show) lamp <= a;
      if (halt) stopped <= 1'b1;
    end
endmodule
