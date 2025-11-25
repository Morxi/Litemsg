# Swagger UI 集成说明

本项目已成功集成 `github.com/swaggo/http-swagger`，提供了更现代化和标准化的 Swagger UI 支持。

## 依赖包

项目使用了以下 Swagger 相关的包：

- `github.com/swaggo/http-swagger` - HTTP Swagger 中间件
- `github.com/swaggo/files` - Swagger UI 静态文件
- `github.com/swaggo/swag` - Swagger 文档生成工具

## 安装步骤

1. **更新 Go 依赖**：
   ```bash
   go mod tidy
   ```

2. **安装 swag 命令行工具**（如果还未安装）：
   ```bash
   go install github.com/swaggo/swag/cmd/swag@latest
   ```

## 生成 API 文档

项目已配置了自动生成 API 文档的命令。使用以下任一方式生成：

### 使用 go generate
```bash
# 从项目根目录
go generate ./...

# 或只生成命令相关
go generate ./cmd/...
```

### 使用 Makefile（如果可用）
```bash
make swagger
```

### 手动生成
```bash
swag init -g ./cmd/main.go -o ../docs --parseDependency --parseInternal
```

## 访问 Swagger UI

启动应用后，可以通过以下 URL 访问 Swagger UI：

- **主要入口**: http://localhost:8090/swagger/
- **兼容路由**: http://localhost:8090/swagger

Swagger UI 将自动加载 API 文档并提供交互式的 API 测试界面。

## 特性

- ✅ 使用官方 `http-swagger` 中间件
- ✅ 支持深度链接（Deep Linking）
- ✅ 默认展开列表视图
- ✅ 自动加载生成的 API 文档
- ✅ 向后兼容旧的 `/swagger` 路由（自动重定向）

## 代码示例

在 `internal/api/routes/swagger.go` 中的实现：

```go
import (
    _ "github.com/morxi/NiteChat/docs" // 导入生成的文档
    httpSwagger "github.com/swaggo/http-swagger"
)

func RegisterSwaggerRoute(se *core.ServeEvent) {
    // 使用 http-swagger 中间件处理所有 swagger 相关请求
    se.Router.GET("/swagger/*", func(e *core.RequestEvent) error {
        httpSwagger.Handler(
            httpSwagger.URL("/swagger/doc.json"),
            httpSwagger.DeepLinking(true),
            httpSwagger.DocExpansion("list"),
            httpSwagger.DomID("swagger-ui"),
        ).ServeHTTP(e.Response, e.Request)
        return nil
    })
}
```

## 配置选项

`http-swagger` 支持多种配置选项：

- `httpSwagger.URL(url)` - 指定 API 定义的 URL
- `httpSwagger.DeepLinking(enabled)` - 启用/禁用深度链接
- `httpSwagger.DocExpansion(expansion)` - 设置文档展开模式（"list", "full", "none"）
- `httpSwagger.DomID(id)` - 设置 Swagger UI 的 DOM ID
- `httpSwagger.InstanceName(name)` - 设置 Swagger 实例名称（用于多个 Swagger 实例）

## 故障排除

### 1. 找不到 docs 包

确保已生成 API 文档：
```bash
go generate ./cmd/...
```

### 2. 404 错误

检查应用是否正确启动，并确认路由已注册：
- 查看 `internal/api/routes.go` 中是否调用了 `routes.RegisterSwaggerRoute(se)`

### 3. 文档未更新

删除旧的文档并重新生成：
```bash
rm -rf docs/docs.go docs/swagger.json docs/swagger.yaml
go generate ./cmd/...
```

## 参考资源

- [swaggo/swag 官方文档](https://github.com/swaggo/swag)
- [swaggo/http-swagger](https://github.com/swaggo/http-swagger)
- [Swagger 注解指南](https://github.com/swaggo/swag#declarative-comments-format)

