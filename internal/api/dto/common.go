package dto

// ErrorResponse represents an error response
type ErrorResponse struct {
	Message string `json:"message" example:"Error message describing what went wrong"`
	Code    string `json:"code,omitempty" example:"INVALID_INPUT"`
}

// ValidationError represents a validation error
type ValidationError struct {
	Field   string `json:"field" example:"nickname"`
	Message string `json:"message" example:"must be at least 3 characters"`
}

// ValidationErrorResponse represents validation error response
type ValidationErrorResponse struct {
	Message string            `json:"message" example:"Validation failed"`
	Errors  []ValidationError `json:"errors"`
}

// Pagination represents pagination metadata
type Pagination struct {
	Page       int `json:"page" example:"1"`
	PageSize   int `json:"page_size" example:"50"`
	Total      int `json:"total" example:"200"`
	TotalPages int `json:"total_pages" example:"4"`
}

// PaginatedResponse represents a paginated response
type PaginatedResponse struct {
	Data       interface{} `json:"data"`
	Pagination Pagination  `json:"pagination"`
}
