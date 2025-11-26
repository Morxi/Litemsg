#!/bin/bash

# 杀死占用8422端口的进程脚本

PORT=8090

# echo "正在检查端口 $PORT 的使用情况..."

# 查找占用端口的进程ID
PID=$(lsof -ti:$PORT)

if [ -z "$PID" ]; then
    echo "端口 $PORT 当前没有被任何进程占用"
else
    echo "发现以下进程占用端口 $PORT:"
    lsof -i:$PORT

    echo ""
    echo "正在终止进程 $PID..."

    # 尝试优雅地终止进程
    kill -TERM $PID

    # 等待3秒
    sleep 3

    # 检查进程是否还在运行
    if kill -0 $PID 2>/dev/null; then
        echo "进程仍在运行，强制终止..."
        kill -KILL $PID
        sleep 1
    fi

    # 最终检查
    if kill -0 $PID 2>/dev/null; then
        echo "错误: 无法终止进程 $PID"
        exit 1
    else
        echo "成功终止进程 $PID"
    fi
fi

echo ""
echo "确认端口 $PORT 已释放:"
if lsof -i:$PORT; then
    echo "警告: 端口仍被占用"
    exit 1
else
    echo "✓ 端口 $PORT 已成功释放"
fi

go run cmd/main.go serve