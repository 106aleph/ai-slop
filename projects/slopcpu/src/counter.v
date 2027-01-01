// いまどこを読んでいるか
module counter (
    input clk,
    input reset,
    input go,
    input leap,
    input [7:0] to,
    output reg [7:0] pc,
    output [7:0] after
);
  assign after = pc + 8'd1;
  always @(posedge clk)
    if (reset) pc <= 8'd0;
    else if (go) pc <= leap ? to : after;
endmodule
