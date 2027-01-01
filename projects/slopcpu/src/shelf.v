// 手元の棚。甲乙丙丁戊己庚辛の 8 つに、1 バイトずつ置ける
module shelf (
    input clk,
    input reset,
    input write,
    input [2:0] to,
    input [7:0] value,
    input [2:0] from_a,
    input [2:0] from_b,
    output [7:0] a,
    output [7:0] b,
    output [63:0] all
);
  reg [7:0] r[0:7];
  integer i;
  always @(posedge clk)
    if (reset) for (i = 0; i < 8; i = i + 1) r[i] <= 8'd0;
    else if (write) r[to] <= value;
  assign a = r[from_a];
  assign b = r[from_b];
  assign all = {r[7], r[6], r[5], r[4], r[3], r[2], r[1], r[0]};
endmodule
