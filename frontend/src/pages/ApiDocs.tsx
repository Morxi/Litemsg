import SwaggerUI from "swagger-ui-react";
import "swagger-ui-react/swagger-ui.css";

const ApiDocs = () => {
    return (
        <div className="h-screen w-full overflow-auto bg-white">
            <SwaggerUI url="/api/openapi/doc.json" />
        </div>
    );
};

export default ApiDocs;

