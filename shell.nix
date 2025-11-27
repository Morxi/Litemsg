{
  pkgs ? import <nixpkgs> { },
}:
pkgs.mkShell {
  buildInputs = with pkgs; [
    go_1_24
    go-tools
    golangci-lint
    gotools
    gopls
    natscli
    sqlite
  ];
}
