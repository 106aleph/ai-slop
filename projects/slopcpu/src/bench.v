// 手元で動かすための台。命令と、メモリーの初めの中身をファイルから読む
`timescale 1ns / 1ns
module bench;
  reg clk = 0, reset = 1;
  reg [15:0] rom[0:255];
  reg [7:0] ram[0:255];
  reg [7:0] buttons = 0;
  wire [7:0] pc, address, data_out, lamp;
  wire store, stopped;
  wire [63:0] shelves;
  reg [8*256-1:0] rom_file, ram_file;
  integer most, i;
  cpu cpu (.clk(clk), .reset(reset), .code(rom[pc]), .data_in(ram[address]), .buttons(buttons), .pc(pc), .address(address), .data_out(data_out), .store(store), .lamp(lamp), .stopped(stopped), .shelves(shelves));
  always @(posedge clk) if (store) ram[address] <= data_out;
  always @(lamp) if (!reset) $display("%0d", lamp);
  initial begin
    if (!$value$plusargs("rom=%s", rom_file) || !$value$plusargs("ram=%s", ram_file) || !$value$plusargs("steps=%d", most)) $fatal;
    $readmemh(rom_file, rom);
    $readmemh(ram_file, ram);
    #1 clk = 1;
    #1 clk = 0;
    reset = 0;
    for (i = 0; i < most && !stopped; i = i + 1) begin
      #1 clk = 1;
      #1 clk = 0;
    end
    $display("%s pc=%0d shelves=%h", stopped ? "stopped" : "running", pc, shelves);
    $finish;
  end
endmodule
