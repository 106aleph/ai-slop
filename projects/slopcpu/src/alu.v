// 計算するところ。足す、引く、くらべる、ずらす
module alu (
    input  [7:0] a,
    input  [7:0] b,
    input  [2:0] how,
    output reg [7:0] y
);
  // 引き算は、b を裏返して 1 を足す。足し算の回路は 1 つで足りる
  wire minus = how == 3'd1 || how == 3'd7;
  wire [8:0] sum = {1'b0, a} + {1'b0, b ^ {8{minus}}} + {8'b0, minus};
  always @* begin
    case (how)
      3'd0, 3'd1: y = sum[7:0];
      3'd2: y = a & b;
      3'd3: y = a | b;
      3'd4: y = a ^ b;
      3'd5: y = a << b[2:0];
      3'd6: y = a >> b[2:0];
      default: y = {7'b0, ~sum[8]};  // 桁が足りなければ、a のほうが小さい
    endcase
  end
endmodule
