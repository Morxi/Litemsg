# Swagger UI 使用示例

## 基本使用

### 1. 启动应用

```bash
cd /home/moxi/Projects/NiteChat
go run cmd/main.go serve
```

### 2. 访问 Swagger UI

打开浏览器访问：
- http://localhost:8090/swagger/

### 3. 测试 API

在 Swagger UI 中：
1. 选择一个 API 端点
2. 点击 "Try it out"
3. 填写必要的参数
4. 点击 "Execute" 执行请求
5. 查看响应结果

## 代码集成示例

### 在其他路由中使用 http-swagger

如果需要在其他地方添加 Swagger 支持，可以参考以下代码：

```go
package routes

import (
    _ "github.com/morxi/NiteChat/docs" // 导入生成的文档
    "github.com/pocketbase/pocketbase/core"
    httpSwagger "github.com/swaggo/http-swagger"
)

func RegisterSwaggerRoute(se *core.ServeEvent) {
    // 基本使用
    se.Router.GET("/swagger/*", func(e *core.RequestEvent) error {
        httpSwagger.Handler().ServeHTTP(e.Response, e.Request)
        return nil
    })
    
    // 带配置的使用
    se.Router.GET("/swagger/*", func(e *core.RequestEvent) error {
        httpSwagger.Handler(
            httpSwagger.URL("/swagger/doc.json"),        // API 定义 URL
            httpSwagger.DeepLinking(true),               // 启用深度链接
            httpSwagger.DocExpansion("list"),            // 文档展开模式
            httpSwagger.DomID("swagger-ui"),             // DOM ID
            httpSwagger.DefaultModelsExpandDepth(1),     // 默认模型展开深度
            httpSwagger.InstanceName("swagger"),         // 实例名称
            httpSwagger.PersistAuthorization(true),      // 持久化授权
        ).ServeHTTP(e.Response, e.Request)
        return nil
    })
}
```

### 自定义 Swagger 配置

```go
import (
    httpSwagger "github.com/swaggo/http-swagger"
)

// 自定义配置
config := &httpSwagger.Config{
    URL:                      "/swagger/doc.json",
    DocExpansion:            "list",
    DomID:                   "swagger-ui",
    InstanceName:            "swagger",
    DeepLinking:             true,
    PersistAuthorization:    true,
    DefaultModelsExpandDepth: 1,
    Plugins: []template.JS{
        `SwaggerUIBundle.plugins.DownloadUrl`,
    },
}

handler := httpSwagger.Handler(
    httpSwagger.Config(*config),
)
```

## API 文档注解示例

### 为新的 API 端点添加 Swagger 注解

```go
// @Summary 创建新用户
// @Description 创建一个新的用户账户
// @Tags users
// @Accept json
// @Produce json
// @Param user body dto.CreateUserRequest true "用户信息"
// @Success 200 {object} dto.UserResponse
// @Failure 400 {object} dto.ErrorResponse
// @Router /api/users [post]
func CreateUser(e *core.RequestEvent) error {
    // 实现代码
}
```

### 复杂的注解示例

```go
// @Summary 获取用户列表
// @Description 获取分页的用户列表，支持过滤和排序
// @Tags users
// @Accept json
// @Produce json
// @Param page query int false "页码" default(1)
// @Param limit query int false "每页数量" default(10)
// @Param sort query string false "排序字段" default(created)
// @Param order query string false "排序方向 (asc/desc)" default(desc)
// @Param filter query string false "过滤条件"
// @Security BearerAuth
// @Success 200 {object} dto.UserListResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Router /api/users [get]
func GetUsers(e *core.RequestEvent) error {
    // 实现代码
}
```

## 常见配置选项

| 选项 | 类型 | 说明 | 默认值 |
|------|------|------|--------|
| `URL` | string | API 定义文件的 URL | `/swagger/doc.json` |
| `DeepLinking` | bool | 启用深度链接 | `true` |
| `DocExpansion` | string | 文档展开模式 (list/full/none) | `"list"` |
| `DomID` | string | Swagger UI 的 DOM ID | `"swagger-ui"` |
| `InstanceName` | string | Swagger 实例名称 | `"swagger"` |
| `PersistAuthorization` | bool | 持久化授权信息 | `false` |
| `DefaultModelsExpandDepth` | int | 默认模型展开深度 | `1` |

## 环境变量配置

可以通过环境变量配置 Swagger：

```bash
# 设置 Swagger 文档 URL
export SWAGGER_DOC_URL="/swagger/doc.json"

# 设置 Swagger UI 标题
export SWAGGER_TITLE="NiteChat API Documentation"

# 设置 API 版本
export SWAGGER_VERSION="1.0.0"
```

## 多实例支持

如果需要支持多个 Swagger 实例：

```go
// 实例 1 - 公共 API
se.Router.GET("/swagger/public/*", func(e *core.RequestEvent) error {
    httpSwagger.Handler(
        httpSwagger.URL("/swagger/public/doc.json"),
        httpSwagger.InstanceName("public"),
    ).ServeHTTP(e.Response, e.Request)
    return nil
})

// 实例 2 - 管理 API
se.Router.GET("/swagger/admin/*", func(e *core.RequestEvent) error {
    httpSwagger.Handler(
        httpSwagger.URL("/swagger/admin/doc.json"),
        httpSwagger.InstanceName("admin"),
    ).ServeHTTP(e.Response, e.Request)
    return nil
})
```

## 安全配置

### 添加身份验证

```go
// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization
// @description Type "Bearer" followed by a space and JWT token

// 在需要身份验证的端点上添加：
// @Security BearerAuth
```

### 添加 OAuth2

```go
// @securityDefinitions.oauth2.application OAuth2Application
// @tokenUrl https://example.com/oauth/token
// @scope.write 写入权限
// @scope.admin 管理员权限
```

## 调试技巧

### 查看生成的文档

```bash
# 查看 JSON 格式的 API 文档
curl http://localhost:8090/swagger/doc.json

# 使用 jq 格式化输出
curl http://localhost:8090/swagger/doc.json | jq .
```

### 验证 Swagger 定义

使用在线验证器：
```bash
# 导出 Swagger 定义
curl http://localhost:8090/swagger/doc.json > swagger.json

# 上传到 https://editor.swagger.io/ 进行验证
```

## 性能优化

### 缓存 Swagger UI 资源

```go
// 添加缓存头
se.Router.GET("/swagger/*", func(e *core.RequestEvent) error {
    // 设置缓存
    e.Response.Header().Set("Cache-Control", "public, max-age=3600")
    
    httpSwagger.Handler().ServeHTTP(e.Response, e.Request)
    return nil
})
```

### 在生产环境禁用 Swagger

```go
import "os"

func RegisterSwaggerRoute(se *core.ServeEvent) {
    // 只在非生产环境启用 Swagger
    if os.Getenv("ENV") != "production" {
        se.Router.GET("/swagger/*", func(e *core.RequestEvent) error {
            httpSwagger.Handler().ServeHTTP(e.Response, e.Request)
            return nil
        })
    }
}
```

