from django.urls import path

from modules.rules import views

urlpatterns = [
    path("rules", views.RuleSetView.as_view()),
    path("rules/impact", views.RuleImpactView.as_view()),
    path("rules/versions", views.RuleVersionListView.as_view()),
    path("rules/versions/<int:version>", views.RuleVersionDetailView.as_view()),
    path("rules/<str:rule_id>", views.RuleDetailView.as_view()),
]
