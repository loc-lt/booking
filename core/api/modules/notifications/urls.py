from django.urls import path

from modules.notifications import views

urlpatterns = [
    path("notification-templates", views.TemplateListView.as_view()),
    path(
        "notification-templates/<str:event_name>/<str:channel>",
        views.TemplateDetailView.as_view(),
    ),
    path("notification-deliveries", views.DeliveryListView.as_view()),
]
